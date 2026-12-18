import { describe, it, expect, beforeEach, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'http';
import { contributionsRouter, serveMediaById } from '../../server/routes/contributions';
import { guestsRouter, __resetJoinRateLimiterForTests } from '../../server/routes/guests';
import { inMemoryStore, seedDefaultEventIfNeeded } from '../../server/db';
import { createGuestSession, validateGuestSession } from '../../server/auth';
import type { SonkhaEvent } from '../../server/types';

/**
 * SEC-06 (Phase A.3) — targeted remediation tests. ADDITIVE; no existing
 * regression assertion is deleted, skipped or weakened.
 *
 * Finding 1 — SVG fallback injection: the placeholder on BOTH media endpoints
 *   is a static SVG with no user-controlled content; hostile display names
 *   (joined through the REAL /api/guest/join path) can never reach the
 *   response body; responses carry image/svg+xml + nosniff + a CSP that
 *   forbids active content (cannot execute when opened directly).
 *
 * Finding 2 — unauthenticated event fabrication: unknown event ids are
 *   rejected (404) with ZERO server-state mutation — no hidden fallback, no
 *   development bypass — while valid-event behavior (incl. alias resolution)
 *   is preserved.
 *
 * Finding 3 — guest-session abuse: /join rejects nonexistent events without
 *   creating sessions, per-IP rate limiting bounds session creation, and
 *   session validation stays correct (self-healing O(1) index) as the map
 *   grows and even after direct store mutation.
 */

const REAL_JPEG_DATA_URL =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==';
const XSS_NAME_BREAKOUT = '</text><script>window.__xss_marker=1</script><text>';
const XSS_NAME_HTML = '<img src=x onerror="window.__xss_marker=1">';
const XSS_NAME_SVG = '<svg onload="window.__xss_marker=1"/>';

describe('SEC-06 (Phase A.3): targeted security remediation', () => {
  let server: http.Server;
  let base: string;
  let demoEvent: SonkhaEvent;

  beforeAll(async () => {
    const app = express();
    app.use(express.json({ limit: '35mb' }));
    app.use('/api/contributions', contributionsRouter);
    app.use('/api/guest', guestsRouter);
    // Same wiring as server.ts: BOTH media endpoints run ONE shared handler.
    app.get('/api/media/:id', serveMediaById);
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const address = server.address();
        if (address && typeof address !== 'string') {
          base = `http://127.0.0.1:${address.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    inMemoryStore.events.clear();
    inMemoryStore.accessCodes.clear();
    inMemoryStore.guestSessions.clear();
    inMemoryStore.contributions.clear();
    inMemoryStore.mediaStorage.clear();
    inMemoryStore.activityLogs.length = 0;
    inMemoryStore.notifications.length = 0;
    __resetJoinRateLimiterForTests();
    demoEvent = seedDefaultEventIfNeeded();
  });

  async function join(displayName: string, eventId: string = demoEvent.id) {
    return fetch(`${base}/api/guest/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId, displayName }),
    });
  }

  async function uploadIntent(body: Record<string, unknown>, eventId: string = demoEvent.id) {
    return fetch(`${base}/api/contributions/upload-intent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId, ...body }),
    });
  }

  async function confirmReq(contributionId: string, body: Record<string, unknown>) {
    return fetch(`${base}/api/contributions/${contributionId}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  /**
   * Real path to the fallback placeholder: join with a hostile display name,
   * upload through the real pipeline, then simulate the legacy state the
   * fallback exists for (accepted contribution whose media is absent).
   */
  async function createAcceptedWithoutMedia(hostileName: string): Promise<{ id: string; token: string }> {
    const joinRes = await join(hostileName);
    expect(joinRes.status).toBe(201);
    const joinBody = await joinRes.json();
    const token: string = joinBody.token;

    const intent = await uploadIntent({
      token,
      idempotencyKey: `f1-${Math.random().toString(36).slice(2, 8)}`,
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 631,
    });
    expect(intent.status).toBe(201);
    const id = (await intent.json()).contributionId as string;

    const ok = await confirmReq(id, { token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 });
    expect(ok.status).toBe(200);

    // Legacy/missing-media state the fallback serves for (media never stored
    // or later purged) — the placeholder path under test.
    inMemoryStore.mediaStorage.delete(id);
    return { id, token };
  }

  // ── Finding 1: SVG fallback injection ─────────────────────────────────────

  for (const [label, hostileName] of [
    ['markup breakout', XSS_NAME_BREAKOUT],
    ['HTML injection', XSS_NAME_HTML],
    ['SVG injection', XSS_NAME_SVG],
  ] as const) {
    it(`fallback SVG never contains guest-controlled markup (${label}) on BOTH media endpoints`, async () => {
      const { id } = await createAcceptedWithoutMedia(hostileName);

      for (const route of [`/api/contributions/media/${id}`, `/api/media/${id}`]) {
        const res = await fetch(`${base}${route}`);
        expect(res.status, `${route} must serve the placeholder`).toBe(200);

        const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
        expect(contentType, `${route} must be image/svg+xml`).toContain('image/svg+xml');
        expect(res.headers.get('x-content-type-options'), `${route} must set nosniff`).toBe('nosniff');
        const csp = res.headers.get('content-security-policy') ?? '';
        expect(csp, `${route} must forbid active content via CSP`).toContain("default-src 'none'");
        expect(csp, `${route} CSP must sandbox the document`).toContain('sandbox');

        const body = await res.text();
        // The hostile name and any active content must be ABSENT — the
        // response cannot execute injected markup when opened directly.
        expect(body, `${route} must not echo the display name`).not.toContain(hostileName);
        expect(body.toLowerCase(), `${route} must contain no script tag`).not.toContain('<script');
        expect(body, `${route} must contain no XSS marker`).not.toContain('window.__xss_marker');
        expect(body.toLowerCase(), `${route} must contain no markup breakout`).not.toContain('</text><script');
        expect(body.toLowerCase(), `${route} must contain no event handler`).not.toContain('onerror');
        expect(body.toLowerCase(), `${route} must contain no svg payload`).not.toContain('<svg onload');
        // Static content still identifies the placeholder
        expect(body).toContain('Sonkha Moment');
      }
    });
  }

  it('real media responses carry nosniff alongside the content-derived type', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const intent = await uploadIntent({
      token: alice.token,
      idempotencyKey: 'f1-real-media',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 631,
    });
    const id = (await intent.json()).contributionId as string;
    expect((await confirmReq(id, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 })).status).toBe(200);

    for (const route of [`/api/contributions/media/${id}`, `/api/media/${id}`]) {
      const res = await fetch(`${base}${route}`);
      expect(res.status).toBe(200);
      expect(res.headers.get('x-content-type-options'), `${route} must set nosniff`).toBe('nosniff');
      expect((res.headers.get('content-type') ?? '').toLowerCase()).toContain('image/jpeg');
    }
  });

  // ── Finding 2: unauthenticated event fabrication ──────────────────────────

  it('unknown event ids are rejected without fabricating state (unauthenticated, repeated)', async () => {
    const eventsBefore = inMemoryStore.events.size;

    const unknownIds = ['evt-fabricated-1', 'evt-fabricated-2', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'];
    for (const unknownId of unknownIds) {
      for (const token of [undefined, 'garbage-token', { evil: 1 }]) {
        const body: Record<string, unknown> = {
          idempotencyKey: `f2-${unknownId}-${String(token)}`,
          fileName: 'photo.jpg',
          mimeType: 'image/jpeg',
          byteSize: 631,
        };
        if (token !== undefined) body.token = token;
        const res = await uploadIntent(body, unknownId);
        // Type-malformed bodies fail input validation (400) before resolution;
        // everything else must 404 at event resolution — never fabricate.
        const expected = typeof token === 'object' ? 400 : 404;
        expect(res.status, `unknown event ${unknownId} (token ${String(token)}) must be ${expected}`).toBe(expected);
      }
    }

    expect(inMemoryStore.events.size, 'no event may be fabricated').toBe(eventsBefore);
    expect(inMemoryStore.contributions.size, 'no reservation may be created').toBe(0);
    expect(inMemoryStore.guestSessions.size).toBe(0);
  });

  it('a valid guest token cannot fabricate events either', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const eventsBefore = inMemoryStore.events.size;

    const res = await uploadIntent({
      token: alice.token,
      idempotencyKey: 'f2-valid-token-fabrication',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 631,
    }, 'evt-does-not-exist');

    expect(res.status).toBe(404);
    expect(inMemoryStore.events.size).toBe(eventsBefore);
    expect(inMemoryStore.contributions.size).toBe(0);
  });

  it('valid-event upload-intent behavior is preserved (direct id and access-code alias)', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');

    const direct = await uploadIntent({
      token: alice.token,
      idempotencyKey: 'f2-direct',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 631,
    });
    expect(direct.status).toBe(201);

    const viaAlias = await uploadIntent({
      token: alice.token,
      idempotencyKey: 'f2-alias',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 631,
    }, 'sonkha-2026');
    expect(viaAlias.status).toBe(201);

    expect(inMemoryStore.contributions.size).toBe(2);
  });

  // ── Finding 3: guest-session abuse controls ───────────────────────────────

  it('joins for nonexistent events create no sessions', async () => {
    const res = await join('Lost Guest', 'evt-not-real');
    expect(res.status).toBe(404);
    expect(inMemoryStore.guestSessions.size, 'no session may be created').toBe(0);
  });

  it('repeated joins are rate-limited per IP', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 15; i++) {
      const res = await join(`Flooder ${i}`);
      statuses.push(res.status);
    }
    const created = statuses.filter(s => s === 201).length;
    const limited = statuses.filter(s => s === 429).length;

    expect(created, 'the per-window limit must bound session creation').toBeLessThanOrEqual(10);
    expect(limited, 'excess joins must be refused').toBeGreaterThan(0);
    expect(statuses.slice(0, created).every(s => s === 201), 'legitimate joins come first').toBe(true);
    expect(statuses.slice(created).every(s => s === 429), 'once limited, joins stay limited').toBe(true);
    expect(inMemoryStore.guestSessions.size, 'refused joins create nothing').toBe(created);

    // The refused response is a clean 429 with a machine-readable code
    const probe = await join('One More');
    expect(probe.status).toBe(429);
    expect((await probe.json()).code).toBe('RATE_LIMITED');

    // The seam resets state deterministically (not an HTTP-reachable bypass)
    __resetJoinRateLimiterForTests();
    const afterReset = await join('After Reset');
    expect(afterReset.status).toBe(201);
  });

  it('session validation is self-healing and never trusts stale index entries', async () => {
    const s1 = createGuestSession(demoEvent.id, 'One');
    const s2 = createGuestSession(demoEvent.id, 'Two');
    const s3 = createGuestSession(demoEvent.id, 'Three');

    expect(validateGuestSession(s1.token, demoEvent.id)?.id).toBe(s1.session.id);
    expect(validateGuestSession(s3.token, demoEvent.id)?.id).toBe(s3.session.id);

    // External store mutation (tests do this): the index must not return
    // stale sessions from a cleared map.
    inMemoryStore.guestSessions.clear();
    expect(validateGuestSession(s1.token, demoEvent.id)).toBeNull();
    expect(validateGuestSession(s3.token, demoEvent.id)).toBeNull();

    // Fresh sessions validate again after the rebuild
    const s4 = createGuestSession(demoEvent.id, 'Four');
    expect(validateGuestSession(s4.token, demoEvent.id)?.id).toBe(s4.session.id);

    // A session inserted by direct store manipulation (bypassing
    // createGuestSession) is still found after index rebuild
    const s5 = createGuestSession(demoEvent.id, 'Five');
    inMemoryStore.guestSessions.delete(s5.session.id);
    inMemoryStore.guestSessions.set('manual-id-5', { ...s5.session, id: 'manual-id-5' });
    expect(validateGuestSession(s5.token, demoEvent.id)?.id).toBe('manual-id-5');

    // Unknown tokens stay rejected
    expect(validateGuestSession('not-a-real-token', demoEvent.id)).toBeNull();
    // Cross-event binding still enforced
    expect(validateGuestSession(s4.token, 'other-event')).toBeNull();
  });

  it('validation cost stays bounded as the session map grows (O(1) lookup)', () => {
    // Structural guarantee: lookups go through the tokenHash index. This is a
    // scaling sanity check (generous bound — not a benchmark claim).
    const tokens: string[] = [];
    for (let i = 0; i < 2000; i++) {
      tokens.push(createGuestSession(demoEvent.id, `Guest ${i}`).token);
    }
    const started = Date.now();
    for (let i = 0; i < 500; i++) {
      const token = tokens[(i * 7919) % tokens.length];
      expect(validateGuestSession(token, demoEvent.id)).not.toBeNull();
    }
    const elapsed = Date.now() - started;
    expect(elapsed, `500 validations across 2000 sessions took ${elapsed}ms`).toBeLessThan(2000);
  });
});

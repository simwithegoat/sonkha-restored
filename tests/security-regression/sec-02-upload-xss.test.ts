import { describe, it, expect, beforeEach, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'http';
import { contributionsRouter } from '../../server/routes/contributions';
import { inMemoryStore, seedDefaultEventIfNeeded } from '../../server/db';
import { createGuestSession } from '../../server/auth';
import type { SonkhaEvent } from '../../server/types';

/**
 * SEC-02 — Upload MIME spoofing & stored XSS regression tests (revision 2).
 *
 * Security boundary under test:
 *   - HTML and SVG payloads must be REJECTED at upload confirmation.
 *   - Invalid file signatures must be rejected even when the declared MIME
 *     type is allowlisted (magic-byte validation, not client claims).
 *   - Oversized payloads must be rejected.
 *   - Media responses must use safe content types and set
 *     X-Content-Type-Options: nosniff (CSP additionally recommended).
 *
 * Revision 2 hardening (false-pass review): a rejected payload must not only
 * return 4xx — it must also never reach `mediaStorage` or the accepted state.
 * The serve-time boundaries (including the separate `/api/media/:id` endpoint
 * and the SVG placeholder with untrusted `contributorName`) live in
 * sec-02-media-endpoints.test.ts.
 *
 * Real Express routes + real store; real guest sessions for legitimate flows.
 * EXPECTED TO FAIL against the vulnerable implementation except for the
 * labelled regression guard (see tests/security-regression/README.md).
 *
 * Fixture note: if remediation adds authorization to /:id/confirm, add a valid
 * guest token to the fixtures below — the payload-rejection contract is
 * unchanged. Do NOT weaken the rejection assertions.
 */

// Genuine 1x1 image fixtures (verified magic bytes: JPEG ffd8ff…ffd9, PNG 89504e47)
const REAL_JPEG_DATA_URL =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==';
const HTML_PAYLOAD_DATA_URL = 'data:text/html;base64,' + Buffer.from('<script>alert("sonkha-xss")</script>').toString('base64');
const SVG_PAYLOAD_DATA_URL =
  'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert("sonkha-xss")</script></svg>').toString('base64');
// Declared as image/jpeg but the bytes are plain text — signature mismatch
const SPOOFED_SIGNATURE_DATA_URL =
  'data:image/jpeg;base64,' + Buffer.from('this is definitely not a jpeg payload').toString('base64');

describe('SEC-02: upload confirmation must reject hostile payloads; media must be served safely', () => {
  let server: http.Server;
  let base: string;
  let demoEvent: SonkhaEvent;

  beforeAll(async () => {
    const app = express();
    app.use(express.json({ limit: '35mb' }));
    app.use('/api/contributions', contributionsRouter);
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const address = server.address();
        if (address && typeof address !== 'string') {
          base = `http://127.0.0.1:${address.port}/api/contributions`;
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
    demoEvent = seedDefaultEventIfNeeded();
  });

  /**
   * Reserve a real pending contribution via the real upload-intent route.
   * Fixture note (Phase A.1): confirmation is now authorized, so the fixture
   * carries the reserving guest's real token — payload-rejection assertions
   * are unchanged.
   */
  let fixtureToken = '';
  async function reserveIntent(key: string, declaredMime = 'image/jpeg', declaredSize = 631): Promise<string> {
    const guest = createGuestSession(demoEvent.id, 'Upload Guest');
    fixtureToken = guest.token;
    const res = await fetch(`${base}/upload-intent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: demoEvent.id,
        token: guest.token,
        idempotencyKey: key,
        fileName: 'photo.jpg',
        mimeType: declaredMime,
        byteSize: declaredSize,
      }),
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    return body.contributionId;
  }

  async function confirm(contributionId: string, fileDataUrl: string) {
    return fetch(`${base}/${contributionId}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileDataUrl, width: 1, height: 1, token: fixtureToken }),
    });
  }

  it('SEC-02.1: HTML payloads must be rejected at upload confirmation', async () => {
    const contributionId = await reserveIntent('sec02-1-html');
    const res = await confirm(contributionId, HTML_PAYLOAD_DATA_URL);

    expect(
      [400, 415],
      'SEC-02.1: data:text/html payloads must be rejected as unsupported media (400/415)'
    ).toContain(res.status);
    expect(
      inMemoryStore.contributions.get(contributionId)?.state,
      'SEC-02.1: a rejected payload must never reach the accepted state'
    ).not.toBe('accepted');
    expect(
      inMemoryStore.mediaStorage.has(contributionId),
      'SEC-02.1: a rejected payload must never be written to media storage'
    ).toBe(false);

    // Defence in depth: whatever the media route does, it must never serve HTML
    const media = await fetch(`${base}/media/${contributionId}`);
    if (media.ok) {
      expect(media.headers.get('content-type') ?? '', 'SEC-02.1: media route must never serve text/html').not.toContain('text/html');
    }
  });

  it('SEC-02.2: SVG payloads must be rejected at upload confirmation', async () => {
    const contributionId = await reserveIntent('sec02-2-svg');
    const res = await confirm(contributionId, SVG_PAYLOAD_DATA_URL);

    expect(
      [400, 415],
      'SEC-02.2: data:image/svg+xml payloads must be rejected (SVG is scriptable and not in the allowlist)'
    ).toContain(res.status);
    expect(inMemoryStore.contributions.get(contributionId)?.state).not.toBe('accepted');
    expect(
      inMemoryStore.mediaStorage.has(contributionId),
      'SEC-02.2: a rejected payload must never be written to media storage'
    ).toBe(false);
  });

  it('SEC-02.3: invalid file signatures must be rejected even when the declared MIME type is allowed', async () => {
    // Intent declares a perfectly allowed image/jpeg …
    const contributionId = await reserveIntent('sec02-3-signature', 'image/jpeg', 37);
    // … but the actual bytes are text, merely labelled as image/jpeg in the data URL.
    const res = await confirm(contributionId, SPOOFED_SIGNATURE_DATA_URL);

    expect(
      [400, 415],
      'SEC-02.3: server must magic-byte-validate content and reject non-image bytes regardless of the declared MIME type'
    ).toContain(res.status);
    expect(
      inMemoryStore.contributions.get(contributionId)?.state,
      'SEC-02.3: signature-mismatched content must never be accepted'
    ).not.toBe('accepted');
    expect(
      inMemoryStore.mediaStorage.has(contributionId),
      'SEC-02.3: signature-mismatched content must never be written to media storage'
    ).toBe(false);
  });

  it('SEC-02.4: oversized payloads must be rejected', async () => {
    // Intent declares a small, valid size (the intent-level check is not under test here);
    // the actual bytes sent at confirmation are over the 25 MB policy limit.
    const contributionId = await reserveIntent('sec02-4-oversize', 'image/jpeg', 631);
    // Valid JPEG magic + ~25.5 MiB payload — over the 25 MB policy, under the 35 MB body limit
    const oversized = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff]),
      Buffer.alloc(25 * 1024 * 1024 + 512 * 1024, 0x42),
      Buffer.from([0xff, 0xd9]),
    ]);
    const res = await confirm(
      contributionId,
      'data:image/jpeg;base64,' + oversized.toString('base64')
    );

    expect(
      [400, 413, 415],
      'SEC-02.4: payloads above the 25 MB limit must be rejected at confirmation'
    ).toContain(res.status);
    expect(inMemoryStore.contributions.get(contributionId)?.state).not.toBe('accepted');
    expect(
      inMemoryStore.mediaStorage.has(contributionId),
      'SEC-02.4: an oversized payload must never be written to media storage'
    ).toBe(false);
  });

  it('SEC-02.5: media responses must use an allowlisted image content type (regression guard)', async () => {
    const contributionId = await reserveIntent('sec02-5-legit');
    const res = await confirm(contributionId, REAL_JPEG_DATA_URL);
    expect(res.status).toBe(200);

    const media = await fetch(`${base}/media/${contributionId}`);
    expect(media.status).toBe(200);
    const contentType = (media.headers.get('content-type') ?? '').split(';')[0].trim();
    expect(
      ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'],
      `SEC-02.5: media must be served with an allowlisted image content type (got "${contentType}")`
    ).toContain(contentType);
  });

  it('SEC-02.6: media responses must set X-Content-Type-Options: nosniff', async () => {
    const contributionId = await reserveIntent('sec02-6-nosniff');
    const res = await confirm(contributionId, REAL_JPEG_DATA_URL);
    expect(res.status).toBe(200);

    const media = await fetch(`${base}/media/${contributionId}`);
    expect(media.status).toBe(200);
    expect(
      media.headers.get('x-content-type-options'),
      'SEC-02.6: media responses must send X-Content-Type-Options: nosniff to prevent MIME sniffing'
    ).toBe('nosniff');
  });
});

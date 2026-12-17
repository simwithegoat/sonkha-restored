import { describe, it, expect, beforeEach, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'http';
import { contributionsRouter } from '../../server/routes/contributions';
import { inMemoryStore, seedDefaultEventIfNeeded } from '../../server/db';
import { createGuestSession } from '../../server/auth';
import type { SonkhaEvent } from '../../server/types';

/**
 * SEC-01 (Phase A) — Guest-identity gap tests. ADDITIVE acceptance tests,
 * created alongside the Phase A application fixes (the accepted R2 package is
 * left byte-identical). These cover gaps the accepted SEC-01 tests do not:
 *
 *   1. Body `guestSessionId` must be ignored even when a valid token is sent
 *      (binding follows the token, never the body).
 *   2. Event binding: a token issued for event A must be rejected on event B.
 *   3. Invalid/garbage tokens -> 401.
 *   4. Anonymous uploads (no token) -> 401.
 *   5. Removal: body `guestSessionId` of the owner cannot substitute for the
 *      caller's credentials (401) nor authorize a different guest (403).
 *   6. Body role claims combined with another guest's token stay rejected.
 *   7. The list endpoint ignores the legacy ?guestSessionId= parameter.
 *   8. The list endpoint derives isOwn / myContributions from the validated
 *      token (legitimate guest workflow preserved).
 *   9. Event binding on removal.
 *
 * All tests here are EXPECTED TO PASS after Phase A.
 */

const REAL_JPEG_DATA_URL =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==';

describe('SEC-01 (Phase A): guest identity derives exclusively from validated tokens', () => {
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

  async function uploadIntent(body: Record<string, unknown>, eventId = demoEvent.id) {
    return fetch(`${base}/upload-intent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId, ...body }),
    });
  }

  // Fixture note (Phase A.1): confirmation is now authorized — the confirming
  // guest's real token must accompany the request (assertions are unchanged).
  async function confirm(contributionId: string, token: string) {
    return fetch(`${base}/${contributionId}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1, token }),
    });
  }

  async function remove(contributionId: string, body: Record<string, unknown>) {
    return fetch(`${base}/${contributionId}/remove`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async function list(query: string) {
    return fetch(`${base}/?${query}`);
  }

  it('body guestSessionId is ignored when a valid token is present — binding follows the token', async () => {
    const me = createGuestSession(demoEvent.id, 'Token Holder');
    const victim = createGuestSession(demoEvent.id, 'Victim');

    const res = await uploadIntent({
      token: me.token,
      guestSessionId: victim.session.id, // hostile claim alongside a valid token
      idempotencyKey: 'gap-1-body-id-ignored',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
    });

    expect(res.status).toBe(201);
    const { contributionId } = await res.json();
    const contrib = inMemoryStore.contributions.get(contributionId);
    expect(contrib?.guestSessionId, 'binding must follow the validated token').toBe(me.session.id);
    expect(contrib?.guestSessionId).not.toBe(victim.session.id);
    expect(contrib?.contributorRole).toBe('guest');
    expect(contrib?.userId, 'no organizer identity may be inherited').toBeUndefined();
  });

  it('event binding: a token issued for another event must be rejected with 401', async () => {
    const otherEvent = { ...demoEvent, id: 'other-evt-001' };
    inMemoryStore.events.set(otherEvent.id, otherEvent);
    const stranger = createGuestSession(otherEvent.id, 'Out-of-towner');

    const res = await uploadIntent({
      token: stranger.token,
      idempotencyKey: 'gap-2-cross-event',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
    });

    expect(res.status, 'cross-event tokens must not authenticate').toBe(401);
    expect(inMemoryStore.contributions.size).toBe(0);
  });

  it('invalid or garbage tokens are rejected with 401', async () => {
    const res = await uploadIntent({
      token: 'not-a-real-token-0000000000000000',
      guestSessionId: 'guest-session-forged-0001',
      idempotencyKey: 'gap-3-garbage-token',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
    });

    expect(res.status, 'invalid credentials must return 401').toBe(401);
    expect(inMemoryStore.contributions.size).toBe(0);
  });

  it('anonymous uploads (no token) are rejected with 401', async () => {
    const res = await uploadIntent({
      idempotencyKey: 'gap-4-anonymous',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
    });

    expect(res.status, 'anonymous uploads must be rejected').toBe(401);
    expect(inMemoryStore.contributions.size).toBe(0);
  });

  it('removal: the owner’s body guestSessionId cannot substitute for the caller’s credentials', async () => {
    const owner = createGuestSession(demoEvent.id, 'Owner');
    const intent = await uploadIntent({
      token: owner.token,
      idempotencyKey: 'gap-5-own-photo',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
    });
    const { contributionId } = await intent.json();
    await confirm(contributionId, owner.token);

    // Attacker knows the owner's session id but has no token
    const res = await remove(contributionId, { guestSessionId: owner.session.id });

    expect(res.status, 'body-only session claims must not authorize deletion').toBe(401);
    expect(inMemoryStore.contributions.get(contributionId)?.state).toBe('accepted');
  });

  it('removal: body role claims combined with another guest’s token stay rejected (403)', async () => {
    const owner = createGuestSession(demoEvent.id, 'Owner');
    const intent = await uploadIntent({
      token: owner.token,
      idempotencyKey: 'gap-6-own-photo',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
    });
    const { contributionId } = await intent.json();
    await confirm(contributionId, owner.token);

    const other = createGuestSession(demoEvent.id, 'Other');
    const res = await remove(contributionId, {
      token: other.token,
      organizerRole: 'owner', // hostile claim alongside someone else's token
      guestSessionId: owner.session.id,
    });

    expect(res.status, 'valid identity without ownership must return 403').toBe(403);
    expect(inMemoryStore.contributions.get(contributionId)?.state).toBe('accepted');
  });

  it('event binding on removal: a token for another event is rejected', async () => {
    const owner = createGuestSession(demoEvent.id, 'Owner');
    const intent = await uploadIntent({
      token: owner.token,
      idempotencyKey: 'gap-9-own-photo',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
    });
    const { contributionId } = await intent.json();
    await confirm(contributionId, owner.token);

    const otherEvent = { ...demoEvent, id: 'other-evt-002' };
    inMemoryStore.events.set(otherEvent.id, otherEvent);
    const stranger = createGuestSession(otherEvent.id, 'Stranger');

    const res = await remove(contributionId, { token: stranger.token });

    expect([401, 403], 'cross-event tokens must not authorize removal').toContain(res.status);
    expect(inMemoryStore.contributions.get(contributionId)?.state).toBe('accepted');
  });

  it('list endpoint ignores the legacy ?guestSessionId= parameter (no token → no own-items leak)', async () => {
    const owner = createGuestSession(demoEvent.id, 'Owner');
    const intent = await uploadIntent({
      token: owner.token,
      idempotencyKey: 'gap-7-list-spoof',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
    });
    const { contributionId } = await intent.json();
    await confirm(contributionId, owner.token);

    // Attacker passes the victim's session id as a query parameter
    const res = await list(`eventId=${demoEvent.id}&guestSessionId=${owner.session.id}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.myContributions, 'query-supplied identity must not leak the victim’s items').toHaveLength(0);
    for (const c of body.contributions) {
      expect(c.isOwn, 'isOwn must never be granted via query parameter').toBe(false);
    }
    expect(contributionId).toBeTruthy();
  });

  it('list endpoint derives isOwn / myContributions from the validated token (legit workflow preserved)', async () => {
    const owner = createGuestSession(demoEvent.id, 'Owner');
    const intent = await uploadIntent({
      token: owner.token,
      idempotencyKey: 'gap-8-list-legit',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
    });
    const { contributionId } = await intent.json();
    await confirm(contributionId, owner.token);

    const res = await fetch(`${base}/?eventId=${demoEvent.id}`, {
      headers: { Authorization: `Bearer ${owner.token}` },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    const mine = body.contributions.find((c: { id: string }) => c.id === contributionId);
    expect(mine?.isOwn, 'token-derived identity must tag the owner’s own items').toBe(true);
    expect(body.myContributions.map((c: { id: string }) => c.id)).toContain(contributionId);
  });
});

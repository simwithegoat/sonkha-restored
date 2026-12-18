import { describe, it, expect, beforeEach, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'http';
import { contributionsRouter, getGuestActiveCount, releaseExpiredPendingUploads } from '../../server/routes/contributions';
import { guestsRouter } from '../../server/routes/guests';
import { inMemoryStore, seedDefaultEventIfNeeded } from '../../server/db';
import { createGuestSession } from '../../server/auth';
import type { SonkhaEvent } from '../../server/types';

/**
 * SEC-05 (Phase A.2) — Reservation recovery & input hardening. ADDITIVE;
 * no existing regression assertion is deleted, skipped or weakened.
 *
 * M1 — Dead idempotent reservation recovery (retry semantics pinned exactly):
 *   - same guest + key + pending_upload  -> same reservation (idempotent).
 *   - same guest + key + accepted        -> same record; confirm idempotent;
 *     media/metadata NEVER overwritten.
 *   - same guest + key + rejected/deleted -> terminal record preserved
 *     untouched; retry gets a FRESH reservation (quota/capacity enforced);
 *     a terminal record can never trap a key and is never revived.
 *   - different guest + same key         -> never resolves to a foreign record.
 *   - stale pending reservations are swept before lookup and before confirm
 *     state decisions (slow confirm after expiry -> 409, then recovery works).
 *
 * G3 — Explicit confirmation eligibility allowlist: only pending_upload is
 *   confirmable; accepted is immutable (200 alreadyConfirmed); deleted,
 *   rejected and UNEXPECTED states -> 409.
 *
 * P3 — Runtime input validation: non-string tokens -> 400; malformed string
 *   tokens -> 401; dimension/string bounds enforced; no arbitrary objects or
 *   oversized strings are persisted.
 *
 * P4 — Phase A regression gaps: role/userId/contributorName spoofing beside a
 *   valid token; cross-event token via alias; accepted-replay immutability;
 *   exact 25 MB boundary; MIME alias; malformed media.
 *
 * All tests exercise REAL handlers and assert HTTP responses AND store state.
 */

const REAL_JPEG_DATA_URL =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==';
const REAL_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);
const MAX_BYTE_SIZE = 25 * 1024 * 1024;

describe('SEC-05 (Phase A.2): reservation recovery & input hardening', () => {
  let server: http.Server;
  let base: string;
  let demoEvent: SonkhaEvent;

  beforeAll(async () => {
    const app = express();
    app.use(express.json({ limit: '35mb' }));
    app.use('/api/contributions', contributionsRouter);
    app.use('/api/guest', guestsRouter);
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
    demoEvent = seedDefaultEventIfNeeded();
  });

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

  async function removeReq(contributionId: string, body: Record<string, unknown>) {
    return fetch(`${base}/api/contributions/${contributionId}/remove`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async function reserve(token: string, key: string): Promise<string> {
    const res = await uploadIntent({ token, idempotencyKey: key, fileName: 'photo.jpg', mimeType: 'image/jpeg', byteSize: 631 });
    expect(res.status).toBe(201);
    const body = await res.json();
    return body.contributionId as string;
  }

  function backdate(id: string, minutes: number) {
    const record = inMemoryStore.contributions.get(id)!;
    record.createdAt = new Date(Date.now() - minutes * 60 * 1000).toISOString();
  }

  // ── M1: dead idempotent reservation recovery ──────────────────────────────

  it('same guest + key + active reservation resolves to the same reservation', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const id = await reserve(alice.token, 'm1-active');

    const res = await uploadIntent({ token: alice.token, idempotencyKey: 'm1-active', fileName: 'photo.jpg', mimeType: 'image/jpeg', byteSize: 631 });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.alreadyExists).toBe(true);
    expect(body.contributionId).toBe(id);
    expect(inMemoryStore.contributions.size).toBe(1);
  });

  it('same guest + key + expired/rejected reservation: terminal preserved, retry gets a fresh reservation', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const idOld = await reserve(alice.token, 'm1-expired');
    backdate(idOld, 16);

    // The retry's sweep is what must reject the stale reservation (no manual release).
    const res = await uploadIntent({ token: alice.token, idempotencyKey: 'm1-expired', fileName: 'photo.jpg', mimeType: 'image/jpeg', byteSize: 631 });
    expect(res.status, 'a dead reservation must not trap the retry').toBe(201);
    const body = await res.json();
    expect(body.alreadyExists).toBeFalsy();
    const idNew = body.contributionId as string;
    expect(idNew).not.toBe(idOld);

    // Terminal record preserved untouched as history; fresh record active
    expect(inMemoryStore.contributions.get(idOld)?.state).toBe('rejected');
    expect(inMemoryStore.contributions.get(idNew)?.state).toBe('pending_upload');
    expect(inMemoryStore.contributions.size).toBe(2);

    // Fresh reservation confirms normally — recovery completes
    const ok = await confirmReq(idNew, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 });
    expect(ok.status).toBe(200);
    expect(inMemoryStore.contributions.get(idNew)?.state).toBe('accepted');
    expect(inMemoryStore.contributions.get(idOld)?.state, 'the dead record is never revived').toBe('rejected');
  });

  it('same guest + key + deleted reservation: retry gets a fresh reservation, deletion preserved', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const idOld = await reserve(alice.token, 'm1-deleted');
    const del = await removeReq(idOld, { token: alice.token });
    expect(del.status).toBe(200);

    const res = await uploadIntent({ token: alice.token, idempotencyKey: 'm1-deleted', fileName: 'photo.jpg', mimeType: 'image/jpeg', byteSize: 631 });
    expect(res.status).toBe(201);
    const idNew = (await res.json()).contributionId as string;
    expect(idNew).not.toBe(idOld);
    expect(inMemoryStore.contributions.get(idOld)?.state, 'deletion is preserved').toBe('deleted');
    expect(inMemoryStore.contributions.get(idNew)?.state).toBe('pending_upload');

    const ok = await confirmReq(idNew, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 });
    expect(ok.status).toBe(200);
  });

  it('different guest + same key never resolves to a foreign record (active or terminal)', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const bob = createGuestSession(demoEvent.id, 'Bob');

    // Alice's active record
    const idActive = await reserve(alice.token, 'm1-foreign-active');
    // Bob must get his own reservation even against an ACTIVE foreign key
    const bobActive = await uploadIntent({ token: bob.token, idempotencyKey: 'm1-foreign-active', fileName: 'photo.jpg', mimeType: 'image/jpeg', byteSize: 631 });
    expect(bobActive.status).toBe(201);
    expect((await bobActive.json()).contributionId).not.toBe(idActive);

    // Alice's terminal record must stay invisible to Bob too
    const idTerm = await reserve(alice.token, 'm1-foreign-terminal');
    await removeReq(idTerm, { token: alice.token });
    const bobTerm = await uploadIntent({ token: bob.token, idempotencyKey: 'm1-foreign-terminal', fileName: 'photo.jpg', mimeType: 'image/jpeg', byteSize: 631 });
    expect(bobTerm.status).toBe(201);
    const bobTermBody = await bobTerm.json();
    expect(bobTermBody.contributionId).not.toBe(idTerm);
    expect(JSON.stringify(bobTermBody)).not.toContain(idTerm);
    expect(inMemoryStore.contributions.get(idTerm)?.state).toBe('deleted');
    expect(inMemoryStore.contributions.get(bobTermBody.contributionId)?.guestSessionId).toBe(bob.session.id);
  });

  it('recovery still enforces the per-guest quota and event capacity', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    demoEvent.maxContributionsPerGuest = 2;

    // A dead reservation for the same key
    const idDead = await reserve(alice.token, 'm1-quota-recovery');
    backdate(idDead, 16);

    // Fill the quota with two accepted photos
    const id1 = await reserve(alice.token, 'm1-quota-1');
    expect((await confirmReq(id1, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 })).status).toBe(200);
    const id2 = await reserve(alice.token, 'm1-quota-2');
    expect((await confirmReq(id2, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 })).status).toBe(200);

    // Recovery attempt must NOT bypass quota: swept to rejected, then 429
    const res = await uploadIntent({ token: alice.token, idempotencyKey: 'm1-quota-recovery', fileName: 'photo.jpg', mimeType: 'image/jpeg', byteSize: 631 });
    expect(res.status).toBe(429);
    expect((await res.json()).code).toBe('GUEST_LIMIT_REACHED');
    expect(inMemoryStore.contributions.get(idDead)?.state).toBe('rejected');
    expect(inMemoryStore.contributions.size, 'no fresh reservation on a failed recovery').toBe(3);
    expect(getGuestActiveCount(alice.session.id, demoEvent.id)).toBe(2);

    // Capacity: squeeze the event to its limit; a fresh guest (empty quota)
    // must still be refused by EVENT capacity — proves recovery cannot exceed it
    demoEvent.hardCapacity = 2;
    demoEvent.overflowBuffer = 0;
    const bob = createGuestSession(demoEvent.id, 'Bob');
    const cap = await uploadIntent({ token: bob.token, idempotencyKey: 'm1-capacity-recovery', fileName: 'photo.jpg', mimeType: 'image/jpeg', byteSize: 631 });
    expect(cap.status).toBe(429);
    expect((await cap.json()).code).toBe('ALBUM_CAPACITY_EXHAUSTED');
    expect(inMemoryStore.contributions.size, 'capacity rejection creates nothing').toBe(3);
  });

  it('slow confirmation arriving after expiry: 409, no revival, then recovery succeeds — no duplicates', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const idOld = await reserve(alice.token, 'm1-slow-confirm');
    backdate(idOld, 16);

    // The "in-flight" confirm lands after the TTL elapsed
    const slow = await confirmReq(idOld, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 });
    expect(slow.status, 'a confirm after expiry must never re-accept the freed slot').toBe(409);
    expect(inMemoryStore.contributions.get(idOld)?.state).toBe('rejected');
    expect(inMemoryStore.mediaStorage.size, 'the late confirm must not store media').toBe(0);

    // Recovery: one fresh active reservation, terminal record untouched
    const res = await uploadIntent({ token: alice.token, idempotencyKey: 'm1-slow-confirm', fileName: 'photo.jpg', mimeType: 'image/jpeg', byteSize: 631 });
    expect(res.status).toBe(201);
    const idNew = (await res.json()).contributionId as string;
    const ok = await confirmReq(idNew, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 });
    expect(ok.status).toBe(200);

    const records = Array.from(inMemoryStore.contributions.values()).filter(c => c.idempotencyKey === 'm1-slow-confirm');
    expect(records.map(c => c.state).sort()).toEqual(['accepted', 'rejected']);
  });

  it('concurrent same-key intents create exactly one reservation', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const payload = { token: alice.token, idempotencyKey: 'm1-concurrent', fileName: 'photo.jpg', mimeType: 'image/jpeg', byteSize: 631 };

    const [r1, r2] = await Promise.all([uploadIntent(payload), uploadIntent(payload)]);
    expect([r1.status, r2.status].sort(), 'exactly one 201, one idempotent 200').toEqual([200, 201]);
    expect(inMemoryStore.contributions.size, 'no duplicate active reservations').toBe(1);
  });

  it('concurrent confirms: exactly one acceptance, media never overwritten', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const id = await reserve(alice.token, 'm1-concurrent-confirm');

    const [c1, c2] = await Promise.all([
      confirmReq(id, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 }),
      confirmReq(id, { token: alice.token, fileDataUrl: REAL_PNG_DATA_URL, width: 2, height: 2 }),
    ]);
    expect(c1.status).toBe(200);
    expect(c2.status).toBe(200);
    const bodies = [await c1.json(), await c2.json()];
    expect(bodies.filter(b => b.alreadyConfirmed).length, 'exactly one idempotent replay').toBe(1);
    expect(inMemoryStore.contributions.get(id)?.state).toBe('accepted');
    // Stored media equals exactly one of the two payloads (the winner) — never a blend
    const storedMime = inMemoryStore.mediaStorage.get(id)?.mimeType;
    expect(['image/jpeg', 'image/png']).toContain(storedMime);
    expect(inMemoryStore.contributions.get(id)?.mimeType).toBe(storedMime);
  });

  // ── G3: explicit confirmation eligibility allowlist ───────────────────────

  it('confirmation state allowlist: only pending_upload is confirmable; accepted immutable; all else 409', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');

    // pending_upload -> 200
    const idPending = await reserve(alice.token, 'g3-pending');
    expect((await confirmReq(idPending, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 })).status).toBe(200);

    // accepted -> 200 alreadyConfirmed, media/metadata immutable
    const before = inMemoryStore.contributions.get(idPending)!;
    const replay = await confirmReq(idPending, { token: alice.token, fileDataUrl: REAL_PNG_DATA_URL, width: 9, height: 9 });
    expect(replay.status).toBe(200);
    expect((await replay.json()).alreadyConfirmed).toBe(true);
    expect(inMemoryStore.mediaStorage.get(idPending)?.mimeType).toBe('image/jpeg');
    expect(before.width).toBe(1);
    expect(before.height).toBe(1);
    expect(before.mimeType).toBe('image/jpeg');

    // deleted -> 409
    const idDeleted = await reserve(alice.token, 'g3-deleted');
    await removeReq(idDeleted, { token: alice.token });
    expect((await confirmReq(idDeleted, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 })).status).toBe(409);

    // rejected -> 409
    const idRejected = await reserve(alice.token, 'g3-rejected');
    backdate(idRejected, 16);
    releaseExpiredPendingUploads();
    expect((await confirmReq(idRejected, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 })).status).toBe(409);

    // unexpected/corrupt state -> 409 (allowlist, no blind fall-through)
    const idWeird = await reserve(alice.token, 'g3-weird');
    (inMemoryStore.contributions.get(idWeird) as unknown as { state: string }).state = 'zombie';
    const weird = await confirmReq(idWeird, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 });
    expect(weird.status).toBe(409);
    expect((inMemoryStore.contributions.get(idWeird) as unknown as { state: string }).state).toBe('zombie');
    expect(inMemoryStore.mediaStorage.size, 'no media stored for unconfirmable states').toBe(1); // only idPending
  });

  // ── P3: runtime input validation ─────────────────────────────────────────

  it('non-string tokens are rejected with 400 on upload-intent, confirm and remove', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const id = await reserve(alice.token, 'p3-tokens');
    const before = inMemoryStore.contributions.size;

    for (const bad of [{}, ['x'], 123, true]) {
      const res = await uploadIntent({ token: bad, idempotencyKey: 'p3-bad-token', fileName: 'photo.jpg', mimeType: 'image/jpeg', byteSize: 631 });
      expect(res.status, `upload-intent must reject token type ${JSON.stringify(bad)}`).toBe(400);
      const conf = await confirmReq(id, { token: bad, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 });
      expect(conf.status, 'confirm must reject non-string tokens').toBe(400);
      const rem = await removeReq(id, { token: bad });
      expect(rem.status, 'remove must reject non-string tokens').toBe(400);
    }
    expect(inMemoryStore.contributions.size, 'validation failures write nothing').toBe(before);
    expect(inMemoryStore.contributions.get(id)?.state).toBe('pending_upload');

    // Malformed STRING tokens remain an auth failure (401), not a 400
    const badString = await uploadIntent({ token: 'garbage-token', idempotencyKey: 'p3-bad-string', fileName: 'photo.jpg', mimeType: 'image/jpeg', byteSize: 631 });
    expect(badString.status).toBe(401);
    const remString = await removeReq(id, { token: 'garbage-token' });
    expect(remString.status).toBe(401);
  });

  it('dimension, fileName and caption bounds are enforced; valid values preserved', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const base3 = { token: alice.token, idempotencyKey: 'p3-dims', fileName: 'photo.jpg', mimeType: 'image/jpeg', byteSize: 631 };

    for (const bad of ['wide', 0, -5, 1.5, 99999]) {
      const res = await uploadIntent({ ...base3, width: bad, idempotencyKey: `p3-dim-${String(bad)}` });
      expect(res.status, `width ${String(bad)} must be rejected`).toBe(400);
    }
    const longName = await uploadIntent({ ...base3, idempotencyKey: 'p3-filename', fileName: 'x'.repeat(256) });
    expect(longName.status).toBe(400);
    const longCaption = await uploadIntent({ ...base3, idempotencyKey: 'p3-caption', caption: 'x'.repeat(2001) });
    expect(longCaption.status).toBe(400);

    // Legitimate client values still work
    const good = await uploadIntent({ ...base3, idempotencyKey: 'p3-good', width: 1200, height: 900, caption: 'Kafue sunset' });
    expect(good.status).toBe(201);
    const id = (await good.json()).contributionId as string;
    expect(inMemoryStore.contributions.get(id)?.width).toBe(1200);
    expect(inMemoryStore.contributions.get(id)?.caption).toBe('Kafue sunset');

    // Confirm-side dimensions validated too
    const conf = await confirmReq(id, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 'huge', height: 1 });
    expect(conf.status).toBe(400);
    expect(inMemoryStore.contributions.get(id)?.state).toBe('pending_upload');
  });

  it('guest join validates eventId and displayName types/lengths without breaking defaults', async () => {
    const badEvent = await fetch(`${base}/api/guest/join`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: { evil: 1 }, displayName: 'Ok' }),
    });
    expect(badEvent.status).toBe(400);

    const badName = await fetch(`${base}/api/guest/join`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: demoEvent.id, displayName: { evil: 1 } }),
    });
    expect(badName.status).toBe(400);

    const longName = await fetch(`${base}/api/guest/join`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: demoEvent.id, displayName: 'x'.repeat(101) }),
    });
    expect(longName.status).toBe(400);

    // Empty/omitted displayName keeps its historical default
    const ok = await fetch(`${base}/api/guest/join`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: demoEvent.id, displayName: '' }),
    });
    expect(ok.status).toBe(201);
    expect((await ok.json()).session.displayName).toBe('Guest');
  });

  // ── P4: Phase A regression gaps ──────────────────────────────────────────

  it('role, userId and contributorName spoofing beside a VALID token is inert', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const res = await uploadIntent({
      token: alice.token,
      idempotencyKey: 'p4-spoof',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 631,
      organizerRole: 'owner',
      contributorRole: 'owner',
      userId: 'usr-owner-001',
      contributorName: '<b>Spoofed Host</b>',
      guestSessionId: 'evil-session',
    });
    expect(res.status).toBe(201);
    const id = (await res.json()).contributionId as string;

    const record = inMemoryStore.contributions.get(id)!;
    expect(record.contributorRole).toBe('guest');
    expect(record.userId).toBeUndefined();
    expect(record.contributorName, 'attribution comes from the session, never the body').toBe('Alice');
    expect(record.guestSessionId).toBe(alice.session.id);
  });

  it('negative alias: a token of event B cannot act through event A’s access-code alias', async () => {
    const otherEvent = { ...demoEvent, id: 'other-evt-a2-002' };
    inMemoryStore.events.set(otherEvent.id, otherEvent);
    const bob = createGuestSession(otherEvent.id, 'Bob');

    // 'SONKHA-2026' is the seeded alias of demoEvent — Bob's token belongs to another event
    const res = await uploadIntent({ token: bob.token, idempotencyKey: 'p4-alias', fileName: 'photo.jpg', mimeType: 'image/jpeg', byteSize: 631 }, 'SONKHA-2026');
    expect(res.status, 'alias resolution must not weaken event binding').toBe(401);
    expect(inMemoryStore.contributions.size).toBe(0);
  });

  it('accepted contribution replay can never overwrite media or metadata', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const id = await reserve(alice.token, 'p4-immutable');
    expect((await confirmReq(id, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 4, height: 3 })).status).toBe(200);
    const originalBuffer = inMemoryStore.mediaStorage.get(id)!.buffer;

    const replay = await confirmReq(id, {
      token: alice.token,
      fileDataUrl: REAL_PNG_DATA_URL,
      width: 99,
      height: 99,
      caption: 'overwritten?',
    });
    expect(replay.status).toBe(200);
    expect((await replay.json()).alreadyConfirmed).toBe(true);
    const record = inMemoryStore.contributions.get(id)!;
    expect(record.width).toBe(4);
    expect(record.height).toBe(3);
    expect(record.mimeType).toBe('image/jpeg');
    expect(inMemoryStore.mediaStorage.get(id)!.buffer.equals(originalBuffer), 'media bytes must be immutable').toBe(true);
  });

  it('exact 25 MB boundary: exactly the limit is accepted, one byte over is rejected', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const id = await reserve(alice.token, 'p4-boundary');

    const exact = Buffer.concat([JPEG_MAGIC, Buffer.alloc(MAX_BYTE_SIZE - JPEG_MAGIC.length)]);
    expect(exact.length).toBe(MAX_BYTE_SIZE);
    const atLimit = await confirmReq(id, { token: alice.token, fileDataUrl: 'data:image/jpeg;base64,' + exact.toString('base64'), width: 1, height: 1 });
    expect(atLimit.status, 'the limit itself must be accepted (inclusive)').toBe(200);
    expect(inMemoryStore.contributions.get(id)?.byteSize).toBe(MAX_BYTE_SIZE);

    const id2 = await reserve(alice.token, 'p4-boundary-over');
    const over = Buffer.concat([JPEG_MAGIC, Buffer.alloc(MAX_BYTE_SIZE - JPEG_MAGIC.length + 1)]);
    expect(over.length).toBe(MAX_BYTE_SIZE + 1);
    const overLimit = await confirmReq(id2, { token: alice.token, fileDataUrl: 'data:image/jpeg;base64,' + over.toString('base64'), width: 1, height: 1 });
    expect(overLimit.status).toBe(413);
    expect(inMemoryStore.contributions.get(id2)?.state).toBe('pending_upload');
    expect(inMemoryStore.mediaStorage.has(id2)).toBe(false);
  });

  it('MIME alias image/jpg works; malformed media fails with 4xx and never 500', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');

    // image/jpg alias is normalized and accepted with content-derived MIME
    const idAlias = await reserve(alice.token, 'p4-alias-mime');
    const alias = await confirmReq(idAlias, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL.replace('image/jpeg', 'image/jpg'), width: 1, height: 1 });
    expect(alias.status).toBe(200);
    expect(inMemoryStore.contributions.get(idAlias)?.mimeType).toBe('image/jpeg');

    // Malformed payloads: never 500, never stored
    const idBad = await reserve(alice.token, 'p4-malformed');
    for (const payload of [
      'data:image/jpeg;base64',
      'data:image/jpeg;base64,%%%%',
      'data:image/jpeg;base64,@@@not-base64@@@',
      'https://not-a-data-url.example/x.jpg',
    ]) {
      const res = await confirmReq(idBad, { token: alice.token, fileDataUrl: payload, width: 1, height: 1 });
      expect([400, 413, 415], `malformed payload must yield 4xx: ${payload.slice(0, 32)}`).toContain(res.status);
    }
    expect(inMemoryStore.contributions.get(idBad)?.state).toBe('pending_upload');
    expect(inMemoryStore.mediaStorage.has(idBad)).toBe(false);
  });
});

import { describe, it, expect, beforeEach, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'http';
import { contributionsRouter, getGuestActiveCount, getEventCapacityStats, releaseExpiredPendingUploads } from '../../server/routes/contributions';
import { guestsRouter } from '../../server/routes/guests';
import { inMemoryStore, seedDefaultEventIfNeeded } from '../../server/db';
import { createGuestSession } from '../../server/auth';
import type { SonkhaEvent } from '../../server/types';

/**
 * SEC-04 (Phase A.1) — Upload security hardening acceptance tests. ADDITIVE;
 * the accepted R2 suite files are only fixture-migrated per their own
 * prescribed note (see tests/security-regression/README.md and the fixture
 * note in sec-02-upload-xss.test.ts) — no assertion there was weakened.
 *
 * Boundaries under test (all EXPECTED TO PASS after Phase A.1):
 *   G2  — idempotency scoped to resolved event + guest session; no cross-guest
 *         replay, no key squatting, no foreign contribution IDs; same-guest
 *         retries preserved; access-code aliases resolved to canonical ids
 *         before idempotency/quota/capacity.
 *   G3  — confirmation requires the OWNING guest's token (401 no/invalid
 *         credentials, 403 no ownership); ownership/event from the STORED
 *         contribution; deleted/rejected contributions can never be confirmed
 *         (no resurrection, no overwrites).
 *   Media — content decided by magic bytes; HTML/SVG/unsupported rejected;
 *         MIME spoofing rejected; stored MIME derived from validated content;
 *         25 MB cap enforced at confirmation.
 *   F3  — /api/guest/recover never exposes tokenHash or phoneNumberHash.
 *
 * Every test asserts BOTH the HTTP response and the resulting store state.
 */

// Genuine 1x1 image fixtures (verified magic bytes: JPEG ffd8ff…, PNG 89504e47)
const REAL_JPEG_DATA_URL =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==';
const REAL_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const HTML_PAYLOAD_DATA_URL =
  'data:text/html;base64,' + Buffer.from('<script>alert("sonkha-xss")</script>').toString('base64');
const SVG_PAYLOAD_DATA_URL =
  'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert("sonkha-xss")</script></svg>').toString('base64');
const SPOOFED_TEXT_DATA_URL =
  'data:image/jpeg;base64,' + Buffer.from('this is definitely not a jpeg payload').toString('base64');
// Valid PNG bytes declared as JPEG — content/declaration family mismatch
const PNG_DECLARED_JPEG_DATA_URL =
  'data:image/jpeg;base64,' + Buffer.from(REAL_PNG_DATA_URL.split(',')[1], 'base64').toString('base64');
// Minimal HEIC-branded ISO-BMFF header ("....ftypheic…"), declared as image/heif
const HEIC_BRANDED_DATA_URL =
  'data:image/heif;base64,' + Buffer.concat([Buffer.from('\x00\x00\x00\x18ftypheic'), Buffer.alloc(20)]).toString('base64');

describe('SEC-04 (Phase A.1): idempotency isolation, confirmation authorization, media validation', () => {
  let server: http.Server;
  let base: string;
  let demoEvent: SonkhaEvent;

  beforeAll(async () => {
    // RT-1 fixture migration (no assertion changes): the F3 recovery test
    // below requires OTP exposure in the TEST environment — "test env must
    // expose debugOtp for the flow". RT-1 gates that exposure behind the
    // explicit test-only configuration SONKHA_EXPOSE_OTP_FOR_TESTS; ordinary
    // development and production never receive the code.
    process.env.SONKHA_EXPOSE_OTP_FOR_TESTS = '1';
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
    delete process.env.SONKHA_EXPOSE_OTP_FOR_TESTS;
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

  async function reserve(token: string, key: string): Promise<string> {
    const res = await uploadIntent({
      token,
      idempotencyKey: key,
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 631,
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    return body.contributionId as string;
  }

  // ── G2: idempotency isolation ─────────────────────────────────────────────

  it('cross-guest idempotency replay never resolves to another guest’s contribution', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const bob = createGuestSession(demoEvent.id, 'Bob');

    const idA = await reserve(alice.token, 'shared-key-1');
    const res = await uploadIntent({
      token: bob.token,
      idempotencyKey: 'shared-key-1',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 631,
    });

    expect(res.status, 'replay by another guest must not reuse the reservation').toBe(201);
    const body = await res.json();
    expect(body.contributionId, 'B must get their own contribution id').not.toBe(idA);
    expect(body.alreadyExists).toBeFalsy();
    expect(JSON.stringify(body), 'A’s contribution id must never leak to B').not.toContain(idA);

    // Store state: two independent reservations, correct ownership
    expect(inMemoryStore.contributions.size).toBe(2);
    expect(inMemoryStore.contributions.get(idA)?.guestSessionId).toBe(alice.session.id);
    expect(inMemoryStore.contributions.get(body.contributionId)?.guestSessionId).toBe(bob.session.id);
  });

  it('idempotency key squatting cannot hijack another guest’s upload', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const bob = createGuestSession(demoEvent.id, 'Bob');

    // Bob squats the key first
    const idB = await reserve(bob.token, 'shared-key-2');
    // Alice uses the same key — must get her OWN reservation, not Bob's
    const idA = await reserve(alice.token, 'shared-key-2');
    expect(idA, 'squatting must not resolve to the squatter’s record').not.toBe(idB);

    // Alice confirms HER contribution; ownership must be hers
    const okA = await confirmReq(idA, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 });
    expect(okA.status).toBe(200);
    expect(inMemoryStore.contributions.get(idA)?.guestSessionId).toBe(alice.session.id);
    expect(inMemoryStore.contributions.get(idA)?.state).toBe('accepted');

    // Bob still owns and can confirm his own reservation
    const okB = await confirmReq(idB, { token: bob.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 });
    expect(okB.status).toBe(200);
    expect(inMemoryStore.contributions.get(idB)?.guestSessionId).toBe(bob.session.id);
  });

  it('same-guest retries resolve to their own reservation (legit retry preserved)', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const idA = await reserve(alice.token, 'retry-key-1');

    const res = await uploadIntent({
      token: alice.token,
      idempotencyKey: 'retry-key-1',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 631,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.alreadyExists).toBe(true);
    expect(body.contributionId).toBe(idA);
    expect(inMemoryStore.contributions.size, 'retry must not double-reserve').toBe(1);
  });

  it('access-code aliases resolve to the canonical event for idempotency, quota and capacity', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');

    // Reserve via the human-readable access code (lowercase on purpose)
    const res = await uploadIntent({
      token: alice.token,
      idempotencyKey: 'alias-key-1',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 631,
    }, 'sonkha-2026');
    expect(res.status).toBe(201);
    const { contributionId } = await res.json();

    // Canonical storage + unified quota/capacity accounting
    const record = inMemoryStore.contributions.get(contributionId);
    expect(record?.eventId, 'alias must store the canonical event id').toBe(demoEvent.id);
    expect(getGuestActiveCount(alice.session.id, demoEvent.id), 'quota must see the alias reservation').toBe(1);
    const stats = getEventCapacityStats(demoEvent.id);
    expect(stats?.pendingCount, 'capacity must see the alias reservation').toBe(1);

    // Same guest retry via the canonical id must resolve to the same record
    const retry = await uploadIntent({
      token: alice.token,
      idempotencyKey: 'alias-key-1',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 631,
    }, demoEvent.id);
    expect(retry.status).toBe(200);
    const retryBody = await retry.json();
    expect(retryBody.alreadyExists).toBe(true);
    expect(retryBody.contributionId).toBe(contributionId);
  });

  // ── G3: confirmation authorization ────────────────────────────────────────

  it('anonymous confirmation is rejected with 401 and stores nothing', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const id = await reserve(alice.token, 'confirm-anon');

    const res = await confirmReq(id, { fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 });
    expect(res.status).toBe(401);
    expect(inMemoryStore.contributions.get(id)?.state).toBe('pending_upload');
    expect(inMemoryStore.mediaStorage.size).toBe(0);
  });

  it('another guest’s token cannot confirm a pending upload (403, nothing stored)', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const bob = createGuestSession(demoEvent.id, 'Bob');
    const id = await reserve(alice.token, 'confirm-foreign');

    const res = await confirmReq(id, { token: bob.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 });
    expect(res.status).toBe(403);
    expect(inMemoryStore.contributions.get(id)?.state).toBe('pending_upload');
    expect(inMemoryStore.contributions.get(id)?.guestSessionId).toBe(alice.session.id);
    expect(inMemoryStore.mediaStorage.size).toBe(0);
  });

  it('the owning guest confirms successfully with validated media', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const id = await reserve(alice.token, 'confirm-owner');

    const res = await confirmReq(id, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(inMemoryStore.contributions.get(id)?.state).toBe('accepted');
    expect(inMemoryStore.mediaStorage.get(id)?.mimeType).toBe('image/jpeg');
    expect(inMemoryStore.contributions.get(id)?.mimeType).toBe('image/jpeg');
  });

  it('cross-event tokens cannot confirm (event binding from the stored contribution)', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const id = await reserve(alice.token, 'confirm-binding');

    const otherEvent = { ...demoEvent, id: 'other-evt-a1-002' };
    inMemoryStore.events.set(otherEvent.id, otherEvent);
    const stranger = createGuestSession(otherEvent.id, 'Stranger');

    const res = await confirmReq(id, { token: stranger.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 });
    expect([401, 403], 'cross-event tokens must never confirm').toContain(res.status);
    expect(inMemoryStore.contributions.get(id)?.state).toBe('pending_upload');
    expect(inMemoryStore.mediaStorage.size).toBe(0);
  });

  it('confirmation cannot alter contribution ownership or role attribution', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const id = await reserve(alice.token, 'confirm-ownership');

    const res = await confirmReq(id, {
      token: alice.token,
      fileDataUrl: REAL_JPEG_DATA_URL,
      width: 1,
      height: 1,
      // Hostile body claims alongside the owner's valid token
      guestSessionId: 'forged-session',
      userId: 'usr-owner-001',
      contributorRole: 'owner',
      organizerRole: 'owner',
    });
    expect(res.status).toBe(200);

    const record = inMemoryStore.contributions.get(id);
    expect(record?.guestSessionId, 'ownership must be immutable at confirm').toBe(alice.session.id);
    expect(record?.contributorRole, 'role must stay guest-attributed').toBe('guest');
    expect(record?.userId, 'userId must never be body-claimed').toBeUndefined();
    expect(record?.state).toBe('accepted');
  });

  it('deleted contributions cannot be confirmed (no resurrection)', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const id = await reserve(alice.token, 'confirm-deleted');

    // Owner deletes their pending reservation through the real route
    const del = await fetch(`${base}/api/contributions/${id}/remove`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: alice.token }),
    });
    expect(del.status).toBe(200);
    expect(inMemoryStore.contributions.get(id)?.state).toBe('deleted');

    const res = await confirmReq(id, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 });
    expect(res.status, 'deleted contributions must never flip back').toBe(409);
    expect(inMemoryStore.contributions.get(id)?.state).toBe('deleted');
    expect(inMemoryStore.mediaStorage.size).toBe(0);
  });

  it('rejected contributions cannot be confirmed', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const id = await reserve(alice.token, 'confirm-rejected');

    // Force the real TTL path: age the reservation past PENDING_UPLOAD_TTL_MS
    const record = inMemoryStore.contributions.get(id)!;
    record.createdAt = new Date(Date.now() - 16 * 60 * 1000).toISOString();
    releaseExpiredPendingUploads();
    expect(record.state, 'TTL release must reject the stale reservation').toBe('rejected');

    const res = await confirmReq(id, { token: alice.token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1 });
    expect(res.status).toBe(409);
    expect(inMemoryStore.contributions.get(id)?.state).toBe('rejected');
    expect(inMemoryStore.mediaStorage.size).toBe(0);
  });

  // ── Media validation (content, not claims) ────────────────────────────────

  it('HTML payloads are rejected at confirmation', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const id = await reserve(alice.token, 'media-html');

    const res = await confirmReq(id, { token: alice.token, fileDataUrl: HTML_PAYLOAD_DATA_URL, width: 1, height: 1 });
    expect([400, 415]).toContain(res.status);
    expect(inMemoryStore.contributions.get(id)?.state).toBe('pending_upload');
    expect(inMemoryStore.mediaStorage.size).toBe(0);
  });

  it('SVG payloads are rejected at confirmation', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const id = await reserve(alice.token, 'media-svg');

    const res = await confirmReq(id, { token: alice.token, fileDataUrl: SVG_PAYLOAD_DATA_URL, width: 1, height: 1 });
    expect([400, 415]).toContain(res.status);
    expect(inMemoryStore.contributions.get(id)?.state).toBe('pending_upload');
    expect(inMemoryStore.mediaStorage.size).toBe(0);
  });

  it('MIME spoofing is rejected: content must match the declared type', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');

    // (a) Declared image/png, bytes are not an image at all
    const idA = await reserve(alice.token, 'media-spoof-a');
    const resA = await confirmReq(idA, {
      token: alice.token,
      fileDataUrl: 'data:image/png;base64,' + Buffer.from('total garbage bytes').toString('base64'),
      width: 1,
      height: 1,
    });
    expect(resA.status).toBe(415);
    expect(inMemoryStore.contributions.get(idA)?.state).toBe('pending_upload');

    // (b) Declared image/jpeg, bytes are a real PNG (family mismatch)
    const idB = await reserve(alice.token, 'media-spoof-b');
    const resB = await confirmReq(idB, { token: alice.token, fileDataUrl: PNG_DECLARED_JPEG_DATA_URL, width: 1, height: 1 });
    expect(resB.status).toBe(415);
    expect(inMemoryStore.contributions.get(idB)?.state).toBe('pending_upload');
    expect(inMemoryStore.mediaStorage.size).toBe(0);
  });

  it('stored MIME metadata is derived from validated content (magic bytes)', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const id = await reserve(alice.token, 'media-derived');

    // Declared image/heif; the bytes carry an HEIC brand -> stored as image/heic
    const res = await confirmReq(id, { token: alice.token, fileDataUrl: HEIC_BRANDED_DATA_URL, width: 1, height: 1 });
    expect(res.status).toBe(200);
    expect(inMemoryStore.contributions.get(id)?.mimeType, 'MIME must come from content, not the declaration').toBe('image/heic');
    expect(inMemoryStore.mediaStorage.get(id)?.mimeType).toBe('image/heic');
    expect(inMemoryStore.contributions.get(id)?.state).toBe('accepted');
  });

  it('invalid and malformed media are rejected', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const id = await reserve(alice.token, 'media-invalid');

    // Not a data URL at all
    const res1 = await confirmReq(id, { token: alice.token, fileDataUrl: 'not-a-data-url', width: 1, height: 1 });
    expect(res1.status).toBe(400);
    // Empty base64 payload
    const res2 = await confirmReq(id, { token: alice.token, fileDataUrl: 'data:image/jpeg;base64,', width: 1, height: 1 });
    expect(res2.status).toBe(400);
    // Unsupported declared type (SVG declared), even before content sniffing
    const res3 = await confirmReq(id, {
      token: alice.token,
      fileDataUrl: 'data:image/svg+xml;base64,' + Buffer.from('<svg/>').toString('base64'),
      width: 1,
      height: 1,
    });
    expect(res3.status).toBe(415);

    expect(inMemoryStore.contributions.get(id)?.state).toBe('pending_upload');
    expect(inMemoryStore.mediaStorage.size).toBe(0);
  });

  it('oversized payloads are rejected at confirmation (independent of the body limit)', async () => {
    const alice = createGuestSession(demoEvent.id, 'Alice');
    const id = await reserve(alice.token, 'media-oversize');

    // Valid JPEG signature but over the 25 MB policy cap
    const oversized = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(25 * 1024 * 1024)]);
    const res = await confirmReq(id, {
      token: alice.token,
      fileDataUrl: 'data:image/jpeg;base64,' + oversized.toString('base64'),
      width: 1,
      height: 1,
    });
    expect(res.status).toBe(413);
    expect(inMemoryStore.contributions.get(id)?.state).toBe('pending_upload');
    expect(inMemoryStore.mediaStorage.size).toBe(0);
  });

  // ── F3: recovery response hygiene ─────────────────────────────────────────

  it('recovery response never exposes tokenHash or phoneNumberHash', async () => {
    const join = await fetch(`${base}/api/guest/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: demoEvent.id, displayName: 'Recoverable Guest' }),
    });
    expect(join.status).toBe(201);
    const joinBody = await join.json();
    const token: string = joinBody.token;
    const phone = '+260970000123';

    const otpRes = await fetch(`${base}/api/guest/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, eventId: demoEvent.id, phoneNumber: phone }),
    });
    expect(otpRes.status).toBe(200);
    const otpBody = await otpRes.json();
    const otp: string = otpBody.debugOtp;
    expect(otp, 'test env must expose debugOtp for the flow').toBeTruthy();

    const verify = await fetch(`${base}/api/guest/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, eventId: demoEvent.id, phoneNumber: phone, otp }),
    });
    expect(verify.status).toBe(200);

    const recover = await fetch(`${base}/api/guest/recover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: demoEvent.id, phoneNumber: phone, otp }),
    });
    expect(recover.status).toBe(200);
    const body = await recover.json();

    expect(body.token, 'recovery must issue a fresh token').toBeTruthy();
    const serialized = JSON.stringify(body);
    const original = inMemoryStore.guestSessions.get(joinBody.session.id);
    expect(original?.tokenHash).toBeTruthy();
    expect(serialized, 'tokenHash must never appear in the response').not.toContain(original!.tokenHash);
    expect(serialized, 'phoneNumberHash must never appear in the response').not.toContain(original!.phoneNumberHash);
    expect(body.session.tokenHash).toBeUndefined();
    expect(body.session.phoneNumberHash).toBeUndefined();
    // Safe public shape is preserved for the client
    expect(body.session.id).toBe(joinBody.session.id);
    expect(body.session.displayName).toBe('Recoverable Guest');
    expect(body.session.isVerified).toBe(true);
  });
});

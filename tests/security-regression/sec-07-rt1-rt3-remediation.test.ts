import { describe, it, expect, beforeEach, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'http';
import { contributionsRouter } from '../../server/routes/contributions';
import { guestsRouter, WindowedRateLimiter, resolveClientIp, __resetJoinRateLimiterForTests } from '../../server/routes/guests';
import { inMemoryStore, seedDefaultEventIfNeeded } from '../../server/db';
import type { SonkhaEvent } from '../../server/types';

/**
 * SEC-07 (Phase A.3 follow-up) — RT-1 + RT-3 remediation. ADDITIVE; no
 * existing assertion is deleted, skipped or weakened.
 *
 * RT-1 (recovery-based session/quota bypass): OTP requests, verification
 * attempts and recovery are rate-limited before any session side effect;
 * OTPs are CSPRNG-generated, stored as salted digests, exposed only under
 * explicit test configuration; per-code failed-attempt lockout defeats
 * brute force; per-code use caps + per-phone mint caps + global backstop
 * bound session creation; the per-guest upload quota aggregates across a
 * verified guest's sessions (recovery cannot reset the 20-photo budget).
 *
 * RT-3 (join rate-limit keying): client IP resolution never trusts forwarded
 * headers unless SONKHA_TRUSTED_PROXY_HOPS explicitly configures a known
 * proxy topology (spoofed X-Forwarded-For cannot bypass the default);
 * limiter entries expire and the key space is bounded; a global backstop
 * exists alongside the per-IP bucket; legitimate joins keep working.
 */

const REAL_JPEG_DATA_URL =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==';

describe('SEC-07 (Phase A.3 follow-up): RT-1 recovery abuse + RT-3 limiter keying', () => {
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
    delete process.env.SONKHA_EXPOSE_OTP_FOR_TESTS;
    delete process.env.SONKHA_TRUSTED_PROXY_HOPS;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    inMemoryStore.events.clear();
    inMemoryStore.accessCodes.clear();
    inMemoryStore.guestSessions.clear();
    inMemoryStore.guestRecoveries.clear();
    inMemoryStore.contributions.clear();
    inMemoryStore.mediaStorage.clear();
    inMemoryStore.activityLogs.length = 0;
    inMemoryStore.notifications.length = 0;
    __resetJoinRateLimiterForTests();
    delete process.env.SONKHA_EXPOSE_OTP_FOR_TESTS;
    delete process.env.SONKHA_TRUSTED_PROXY_HOPS;
    demoEvent = seedDefaultEventIfNeeded();
  });

  async function post(path: string, body: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    let json: any = null;
    try { json = await res.json(); } catch { /* non-json */ }
    return { status: res.status, json };
  }

  const join = (displayName: string, headers?: Record<string, string>, eventId: string = demoEvent.id) =>
    post('/api/guest/join', { eventId, displayName }, headers);

  const intent = (token: string, key: string, eventId: string = demoEvent.id) =>
    post('/api/contributions/upload-intent', {
      eventId, token, idempotencyKey: key, fileName: 'photo.jpg', mimeType: 'image/jpeg', byteSize: 631,
    });

  /** Full legitimate verification chain; returns join token + OTP. */
  async function verifiedChain(phone = '+260970000999') {
    process.env.SONKHA_EXPOSE_OTP_FOR_TESTS = '1';
    const j = await join('Recoverable');
    expect(j.status).toBe(201);
    const token = j.json.token as string;
    const otpRes = await post('/api/guest/request-otp', { token, eventId: demoEvent.id, phoneNumber: phone });
    expect(otpRes.status).toBe(200);
    const otp = otpRes.json.debugOtp as string;
    expect(otp).toMatch(/^\d{6}$/);
    return { token, otp, phone, joinSessionId: j.json.session.id as string };
  }

  // ── Scenario 1: /join rate limit exhaustion (original attack) ─────────────
  it('1. exhausting the join limit stops session creation (429 RATE_LIMITED)', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 15; i++) statuses.push((await join(`Flooder ${i}`)).status);
    expect(statuses.filter(s => s === 201).length).toBe(10);
    expect(statuses.filter(s => s === 429).length).toBe(5);
    expect(inMemoryStore.guestSessions.size).toBe(10);
    const probe = await join('One More');
    expect(probe.status).toBe(429);
    expect(probe.json.code).toBe('RATE_LIMITED');
  });

  // ── Scenario 2: repeated /recover cannot mint unbounded sessions ──────────
  it('2. repeated recovery is bounded — session minting cannot run away', async () => {
    const { token, otp, phone } = await verifiedChain();
    const verify = await post('/api/guest/verify-otp', { token, eventId: demoEvent.id, phoneNumber: phone, otp });
    expect(verify.status).toBe(200);

    const statuses: number[] = [];
    const tokens: string[] = [];
    for (let i = 0; i < 12; i++) {
      const r = await post('/api/guest/recover', { eventId: demoEvent.id, phoneNumber: phone, otp });
      statuses.push(r.status);
      if (r.status === 200 && r.json?.token) tokens.push(r.json.token);
    }

    // Minted sessions are hard-bounded: use cap (4 total incl. verify-otp)
    // and per-phone mint cap (3/hour) stop creation; IP window stops the rest.
    expect(tokens.length, 'recovery minting must be bounded').toBeLessThanOrEqual(3);
    expect(tokens.length, 'legitimate recovery must still mint at least one').toBeGreaterThanOrEqual(1);
    expect(statuses.filter(s => s !== 200).length, 'excess recoveries must be refused').toBeGreaterThanOrEqual(9);
    expect(statuses.slice(tokens.length).every(s => s !== 200), 'no session created after the cap').toBe(true);
    // 1 join + at most 3 recovered sessions
    expect(inMemoryStore.guestSessions.size).toBeLessThanOrEqual(4);
    // Refused calls create NO sessions (fail safely)
    const size = inMemoryStore.guestSessions.size;
    await post('/api/guest/recover', { eventId: demoEvent.id, phoneNumber: phone, otp });
    expect(inMemoryStore.guestSessions.size).toBe(size);
  });

  // ── Scenario 3: OTP brute force is impossible ─────────────────────────────
  it('3. repeated wrong OTP attempts lock the code out — brute force fails', async () => {
    // Task 15 (F-1/F-4): brute-force protection is preserved on the
    // REQUESTER's own channel — five wrong codes from the owning session
    // destroy the record. (Pre-Task-15 this scenario used a foreign session,
    // which asserted the Task 14 F-1 vulnerability as a property; foreign and
    // unauthenticated attempts can no longer destroy anyone's record — see
    // sec-09 T-15.1/T-15.2 for those isolation properties.)
    const { token, otp, phone } = await verifiedChain('+260970000555');

    for (let i = 0; i < 5; i++) {
      const r = await post('/api/guest/verify-otp', {
        token, eventId: demoEvent.id, phoneNumber: phone, otp: '000000',
      });
      expect(r.status).toBe(400);
    }
    // After 5 failed attempts the requester's code is destroyed — the CORRECT
    // code no longer works on any channel, and no session was created.
    const withCorrect = await post('/api/guest/recover', { eventId: demoEvent.id, phoneNumber: phone, otp });
    expect(withCorrect.status, 'locked-out code must stay dead').toBe(400);
    expect(inMemoryStore.guestRecoveries.size, 'the dead record is removed').toBe(0);
  });

  // ── Scenario 4: recovery cannot reset the 20-photo guest quota ────────────
  it('4. a verified guest cannot reset the per-guest quota via new sessions', async () => {
    const { token, otp, phone } = await verifiedChain('+260970000444');
    expect((await post('/api/guest/verify-otp', { token, eventId: demoEvent.id, phoneNumber: phone, otp })).status).toBe(200);

    // Fill the budget through the ORIGINAL session (20 pending reservations)
    for (let i = 0; i < 20; i++) {
      const r = await intent(token, `q-${i}`);
      expect(r.status, `reservation ${i} within quota must be granted`).toBe(201);
    }
    expect((await intent(token, 'q-overflow')).json.code).toBe('GUEST_LIMIT_REACHED');

    // Mint a fresh session via recovery — its budget must NOT be fresh
    const rec = await post('/api/guest/recover', { eventId: demoEvent.id, phoneNumber: phone, otp });
    expect(rec.status).toBe(200);
    const freshToken = rec.json.token as string;
    const viaFresh = await intent(freshToken, 'q-fresh-session');
    expect(viaFresh.status, 'quota must aggregate across the verified guest\'s sessions').toBe(429);
    expect(viaFresh.json.code).toBe('GUEST_LIMIT_REACHED');

    // Removing one photo frees exactly one slot for the SAME guest identity
    const first = inMemoryStore.contributions.values().next().value as { id: string };
    const remove = await post(`/api/contributions/${first.id}/remove`, { token });
    expect(remove.status).toBe(200);
    expect((await intent(freshToken, 'q-after-remove')).status, 'recovery sessions share the freed slot').toBe(201);
  });

  // ── Scenario 5: legitimate recovery and session continuity still work ─────
  it('5. legitimate recovery works and both sessions stay valid', async () => {
    const { token, otp, phone, joinSessionId } = await verifiedChain('+260970000333');
    expect((await post('/api/guest/verify-otp', { token, eventId: demoEvent.id, phoneNumber: phone, otp })).status).toBe(200);

    const rec = await post('/api/guest/recover', { eventId: demoEvent.id, phoneNumber: phone, otp });
    expect(rec.status).toBe(200);
    const newToken = rec.json.token as string;
    expect(newToken).toBeTruthy();

    // New session carries the verified identity (continuity) and can upload
    const me = await fetch(`${base}/api/guest/me?eventId=${demoEvent.id}`, { headers: { Authorization: `Bearer ${newToken}` } });
    expect(me.status).toBe(200);
    expect((await me.json()).session.isVerified).toBe(true);
    expect((await intent(newToken, 'legit-recover-upload')).status).toBe(201);

    // Original session still works — recovery does not revoke continuity
    const meOld = await fetch(`${base}/api/guest/me?eventId=${demoEvent.id}`, { headers: { Authorization: `Bearer ${token}` } });
    expect(meOld.status).toBe(200);
    const oldSession = inMemoryStore.guestSessions.get(joinSessionId);
    expect(oldSession?.phoneNumberHash, 'recovered identity is phone-bound for quota').toBeTruthy();
  });

  // ── Scenario 6: per-client limits behind a configured trusted proxy ───────
  it('6. with SONKHA_TRUSTED_PROXY_HOPS configured, distinct proxied clients get distinct buckets', async () => {
    process.env.SONKHA_TRUSTED_PROXY_HOPS = '1';
    const a: number[] = [];
    for (let i = 0; i < 11; i++) {
      a.push((await join(`ClientA-${i}`, { 'X-Forwarded-For': '198.51.100.7' })).status);
    }
    expect(a.filter(s => s === 201).length, 'client A gets its own bucket').toBe(10);
    expect(a[10], 'client A hits its own limit').toBe(429);

    const b = await join('ClientB', { 'X-Forwarded-For': '203.0.113.9' });
    expect(b.status, 'client B is NOT affected by client A\'s exhaustion').toBe(201);
  });

  // ── Scenario 7: spoofed X-Forwarded-For cannot bypass the default ────────
  it('7. spoofed X-Forwarded-For values cannot bypass the limiter (default config)', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 15; i++) {
      statuses.push((await join(`Spoof-${i}`, { 'X-Forwarded-For': `203.0.113.${i}` })).status);
    }
    expect(statuses.filter(s => s === 201).length, 'rotating forged headers change nothing').toBe(10);
    expect(statuses.filter(s => s === 429).length).toBe(5);

    // Same for the OTP endpoints: forged headers cannot reset request budgets
    __resetJoinRateLimiterForTests();
    const j = await join('OtpSpoof', { 'X-Forwarded-For': '8.8.8.8' });
    expect(j.status).toBe(201);
    const token = j.json.token as string;
    const otpStatuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const r = await post('/api/guest/request-otp',
        { token, eventId: demoEvent.id, phoneNumber: `+26097000100${i}` },
        { 'X-Forwarded-For': `1.2.3.${i}` });
      otpStatuses.push(r.status);
    }
    // Per-IP budget is 5/10min: five pass, the sixth is refused — rotating
    // forged headers never move the request out of the socket-IP bucket.
    expect(otpStatuses.slice(0, 5), 'budget applies per socket IP').toEqual([200, 200, 200, 200, 200]);
    expect(otpStatuses[5], 'sixth request is refused').toBe(429);
  });

  // ── Scenario 8: expired limiter entries are cleaned up; key space bounded ─
  it('8. limiter entries expire and the key space is bounded (production limiter class)', () => {
    const limiter = new WindowedRateLimiter(2, 1000, 5);
    const t0 = 1_000_000;
    for (let i = 0; i < 8; i++) limiter.hit(`k${i}`, t0);
    expect(limiter.size, 'key space is hard-capped').toBeLessThanOrEqual(5);

    // All windows expire: the sweep evicts them entirely
    limiter.sweep(t0 + 5000);
    expect(limiter.size, 'expired entries are evicted').toBe(0);

    // A reused key re-arms a fresh window (no leaked state across windows)
    expect(limiter.hit('k1', t0 + 5000)).toBe(false);
    expect(limiter.hit('k1', t0 + 5000)).toBe(false);
    expect(limiter.hit('k1', t0 + 5000), 'third call inside the window is limited').toBe(true);

    // resolveClientIp unit: default ignores forwarded headers entirely
    expect(resolveClientIp('::ffff:10.0.0.5', '9.9.9.9', {})).toBe('10.0.0.5');
    // Configured hop: the Nth-from-right entry is used; malformed falls back
    expect(resolveClientIp('10.0.0.5', '9.9.9.9, 198.51.100.4', { SONKHA_TRUSTED_PROXY_HOPS: '1' } as NodeJS.ProcessEnv)).toBe('198.51.100.4');
    expect(resolveClientIp('10.0.0.5', 'garbage!!', { SONKHA_TRUSTED_PROXY_HOPS: '1' } as NodeJS.ProcessEnv)).toBe('10.0.0.5');
    expect(resolveClientIp('10.0.0.5', undefined, { SONKHA_TRUSTED_PROXY_HOPS: '1' } as NodeJS.ProcessEnv)).toBe('10.0.0.5');
    expect(resolveClientIp('10.0.0.5', '1.1.1.1', { SONKHA_TRUSTED_PROXY_HOPS: '2' } as NodeJS.ProcessEnv)).toBe('10.0.0.5');
  });

  // ── Scenario 9: QR/PIN joining needs no phone registration ────────────────
  it('9. ordinary QR/PIN guests join, upload and confirm with no phone at all', async () => {
    const j = await join('Plain Guest');
    expect(j.status).toBe(201);
    const token = j.json.token as string;
    expect(j.json.session.isVerified).toBe(false);

    const res = await intent(token, 'plain-1');
    expect(res.status).toBe(201);
    const cid = res.json.contributionId as string;
    const confirm = await post(`/api/contributions/${cid}/confirm`, {
      token, fileDataUrl: REAL_JPEG_DATA_URL, width: 1, height: 1,
    });
    expect(confirm.status).toBe(200);

    const sess = inMemoryStore.guestSessions.get(j.json.session.id);
    expect(sess?.phoneNumberHash, 'no phone is collected for ordinary guests').toBeUndefined();
    expect(sess?.isVerified).toBe(false);
    // Unverified guests keep their own per-session budget (phone optional)
    for (let i = 0; i < 19; i++) expect((await intent(token, `plain-${i + 2}`)).status).toBe(201);
    expect((await intent(token, 'plain-overflow')).json.code).toBe('GUEST_LIMIT_REACHED');
  });

  // ── RT-1 OTP exposure + storage hygiene ───────────────────────────────────
  it('10. OTPs are never exposed without explicit test config and are stored hashed', async () => {
    const j = await join('Hygiene');
    const token = j.json.token as string;

    // Without the explicit test-only flag: no debugOtp anywhere in the response
    const noFlag = await post('/api/guest/request-otp', { token, eventId: demoEvent.id, phoneNumber: '+260970000222' });
    expect(noFlag.status).toBe(200);
    expect(noFlag.json.debugOtp, 'ordinary operation must not receive the OTP').toBeUndefined();
    expect(JSON.stringify(noFlag.json)).not.toMatch(/"otp"/);

    // Stored form is a salted digest — never 6 plaintext digits
    const phoneHashEntry = Array.from(inMemoryStore.guestRecoveries.values())[0];
    expect(phoneHashEntry.otpHash).toMatch(/^[a-f0-9]{64}$/);
    expect(phoneHashEntry.otpHash).not.toMatch(/^\d{6}$/);

    // With the explicit test-only configuration: the flow is testable
    process.env.SONKHA_EXPOSE_OTP_FOR_TESTS = '1';
    const withFlag = await post('/api/guest/request-otp', { token, eventId: demoEvent.id, phoneNumber: '+260970000222' });
    expect(withFlag.status).toBe(200);
    expect(withFlag.json.debugOtp, 'test config must expose the code for test flows').toMatch(/^\d{6}$/);
    process.env.SONKHA_EXPOSE_OTP_FOR_TESTS = '1'; // keep state predictable
  });

  // ── RT-1: parameter rotation cannot evade the limits ──────────────────────
  it('11. phone-format variants share one budget; IP limits hold across parameters', async () => {
    const j = await join('Rotator');
    const token = j.json.token as string;
    // Same phone in four spellings: the 3/10min per-phone budget applies to
    // the NORMALIZED identity, not the raw string — the fourth spelling is
    // refused even though its literal form has never been seen.
    const spellings = ['+260 97 000 0111', '260-970-000-111', '260970000111', '260 97 000 01 11'];
    const statuses: number[] = [];
    for (const phoneNumber of spellings) {
      statuses.push((await post('/api/guest/request-otp', { token, eventId: demoEvent.id, phoneNumber })).status);
    }
    expect(statuses.slice(0, 3), 'three requests per normalized phone pass').toEqual([200, 200, 200]);
    expect(statuses[3], 'fourth spelling still exhausts the same per-phone budget').toBe(429);
  });
});

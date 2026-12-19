import { describe, it, expect, beforeEach, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'http';
import { contributionsRouter } from '../../server/routes/contributions';
import { guestsRouter, __resetJoinRateLimiterForTests } from '../../server/routes/guests';
import { inMemoryStore, seedDefaultEventIfNeeded } from '../../server/db';
import { hashPhone } from '../../server/auth';
import type { SonkhaEvent } from '../../server/types';

/**
 * SEC-09 (Task 15) — OTP record isolation & availability remediation.
 *
 * ADDITIVE regression tests for the independently confirmed Task 14 findings:
 *   F-1 — third parties (foreign sessions, unauthenticated /recover) can no
 *         longer exhaust or destroy another requester's pending OTP;
 *   F-2 — request-otp cannot silently clobber another session's record;
 *   F-3 — /recover consumes a use ONLY on successful recovery;
 *   F-4 — attempt accounting is asserted explicitly (both counters).
 *
 * Preserved properties (asserted here and in SEC-07/SEC-08): own-requester
 * five-failure destruction, the four-use cap, session-independent recovery,
 * non-oracle failure bodies, and the TA-3 identity lock consuming nothing.
 */

describe('SEC-09 (Task 15): OTP record isolation & availability', () => {
  let server: http.Server;
  let base: string;
  let demoEvent: SonkhaEvent;
  const EV_Y = 'e9999999-8888-7777-6666-555555555555';

  beforeAll(async () => {
    const app = express();
    app.use(express.json({ limit: '35mb' }));
    app.use('/api/contributions', contributionsRouter);
    app.use('/api/guest', guestsRouter);
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const address = server.address();
        if (address && typeof address !== 'string') base = `http://127.0.0.1:${address.port}`;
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
    inMemoryStore.recoveryAttempts.clear();
    inMemoryStore.contributions.clear();
    inMemoryStore.mediaStorage.clear();
    inMemoryStore.activityLogs.length = 0;
    inMemoryStore.notifications.length = 0;
    __resetJoinRateLimiterForTests();
    delete process.env.SONKHA_EXPOSE_OTP_FOR_TESTS;
    delete process.env.SONKHA_TRUSTED_PROXY_HOPS;
    demoEvent = seedDefaultEventIfNeeded();
    inMemoryStore.events.set(EV_Y, { ...(demoEvent as object), id: EV_Y, name: 'Event Y' } as SonkhaEvent);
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

  async function join(displayName: string, eventId: string = demoEvent.id) {
    const r = await post('/api/guest/join', { eventId, displayName });
    expect(r.status).toBe(201);
    return r.json.token as string;
  }

  async function codeFor(token: string, phone: string, eventId: string = demoEvent.id) {
    process.env.SONKHA_EXPOSE_OTP_FOR_TESTS = '1';
    const r = await post('/api/guest/request-otp', { token, eventId, phoneNumber: phone });
    expect(r.status).toBe(200);
    return r.json.debugOtp as string;
  }

  const verify = (token: string, phone: string, otp: string, eventId: string = demoEvent.id) =>
    post('/api/guest/verify-otp', { token, eventId, phoneNumber: phone, otp });

  const recover = (phone: string, otp: string, eventId: string = demoEvent.id, headers: Record<string, string> = {}) =>
    post('/api/guest/recover', { eventId, phoneNumber: phone, otp }, headers);

  const intent = (token: string, key: string, eventId: string = demoEvent.id) =>
    post('/api/contributions/upload-intent', {
      eventId, token, idempotencyKey: key, fileName: 'p.jpg', mimeType: 'image/jpeg', byteSize: 100,
    });

  const sessionIdOf = (displayName: string) =>
    Array.from(inMemoryStore.guestSessions.values()).find((s) => s.displayName === displayName)!.id;

  const recordOf = (phone: string, displayName: string, eventId: string = demoEvent.id) =>
    inMemoryStore.guestRecoveries.get(`${hashPhone(phone)}|${eventId}|${sessionIdOf(displayName)}`);

  // ── T-15.1 — F-1: foreign verify sessions cannot exhaust a victim record ──
  it('T-15.1: five foreign verify attempts leave the victim record intact (F-1)', async () => {
    const P = '+260975100001';
    const tVic = await join('Victim');
    const c = await codeFor(tVic, P);
    const tAtk = await join('Attacker');

    for (let i = 0; i < 5; i++) {
      expect((await verify(tAtk, P, '111111')).status, `foreign wrong #${i + 1} must be refused`).toBe(400);
    }
    expect((await verify(tAtk, P, c)).status, 'foreign correct-code claim must be refused').toBe(400);

    const record = recordOf(P, 'Victim')!;
    expect(record.attempts, 'foreign attempts must not count against the victim record').toBe(0);
    expect(record.uses, 'foreign attempts must not consume victim uses').toBe(0);
    expect((await verify(tVic, P, c)).status, "the victim's original OTP must still work").toBe(200);
  });

  // ── T-15.2 — F-1: unauthenticated /recover cannot exhaust a victim record ─
  it('T-15.2: five unauthenticated recover attempts leave the victim record intact (F-1)', async () => {
    const P = '+260975200001';
    const tVic = await join('Victim');
    const c = await codeFor(tVic, P);

    for (let i = 0; i < 5; i++) {
      expect((await recover(P, '222222')).status, `unauth burn #${i + 1} must be refused`).toBe(400);
    }

    const record = recordOf(P, 'Victim')!;
    expect(record.attempts, 'unauthenticated guesses must not count against the record').toBe(0);
    expect(record.uses, 'unauthenticated guesses must not consume uses').toBe(0);
    expect((await verify(tVic, P, c)).status, "the victim's original OTP must still work").toBe(200);
  });

  // ── T-15.3 — F-2: request-otp cannot clobber another session's record ────
  it('T-15.3: a second session requesting the same phone cannot clobber the first record (F-2)', async () => {
    const P = '+260975300001';
    const tA = await join('A');
    const cA = await codeFor(tA, P);
    const tB = await join('B');
    const cB = await codeFor(tB, P); // must NOT invalidate cA

    expect((await verify(tA, P, cA)).status, "A's outstanding code must survive B's request").toBe(200);
    expect((await verify(tB, P, cB)).status, "B's own code must work too").toBe(200);

    // Neither session can claim the other's record
    expect((await verify(tB, P, cA)).status, 'B must not be able to use A\'s code').toBe(400);
    expect((await verify(tA, P, cB)).status, 'A must not be able to use B\'s code').toBe(400);

    const recA = recordOf(P, 'A')!;
    const recB = recordOf(P, 'B')!;
    expect(recA.uses, 'A\'s record was consumed only by A').toBe(1);
    expect(recB.uses, 'B\'s record was consumed only by B').toBe(1);
    expect(recA.requestedSessionId).toBe(sessionIdOf('A'));
    expect(recB.requestedSessionId).toBe(sessionIdOf('B'));
    expect(inMemoryStore.guestRecoveries.size, 'each requester owns exactly one record').toBe(2);
  });

  // ── T-15.4 — F-3: failed recovery consumes no use ────────────────────────
  it('T-15.4: recovery without an eligible prior session returns 404 and consumes no use (F-3)', async () => {
    const P = '+260975400001';
    const t = await join('Later');
    const c = await codeFor(t, P);

    const r404 = await recover(P, c);
    expect(r404.status, 'valid code but no prior verified session → the pre-existing 404').toBe(404);
    expect(r404.json.error).toBe('No prior contributions found associated with this phone number for this event.');
    const record = recordOf(P, 'Later')!;
    expect(record.uses, 'the 404 path must not consume a use').toBe(0);

    expect((await verify(t, P, c)).status).toBe(200); // uses = 1
    const rec = await recover(P, c); // session-less — new-device continuity
    expect(rec.status, 'recovery stays session-independent').toBe(200);
    expect(record.uses, 'a successful recovery consumes exactly one use').toBe(2);
    const me = await fetch(`${base}/api/guest/me?eventId=${demoEvent.id}`, {
      headers: { Authorization: `Bearer ${rec.json.token}` },
    });
    expect(me.status, 'the recovered session is valid').toBe(200);
  });

  // ── T-15.5 — preserved: own-requester brute-force destruction ────────────
  it('T-15.5: five wrong codes from the requester still destroy their own record', async () => {
    const P = '+260975500001';
    const t = await join('Typist');
    const c = await codeFor(t, P);

    for (let i = 0; i < 5; i++) {
      expect((await verify(t, P, '999999')).status, `own wrong #${i + 1} must be refused`).toBe(400);
    }
    expect(recordOf(P, 'Typist'), 'the owner record is destroyed after five failures').toBeUndefined();
    expect((await verify(t, P, c)).status, 'the destroyed code no longer works').toBe(400);
  });

  // ── T-15.6 — F-1: per-caller recovery lockout; record intact for others ──
  it('T-15.6: recovery guessers lock out only themselves; the holder still recovers (F-1)', async () => {
    process.env.SONKHA_TRUSTED_PROXY_HOPS = '1';
    const atkHeaders = { 'X-Forwarded-For': '203.0.113.66' };
    const vicHeaders = { 'X-Forwarded-For': '203.0.113.50' };
    const P = '+260975600001';
    const tVic = await join('Victim');
    const c = await codeFor(tVic, P);
    expect((await verify(tVic, P, c)).status).toBe(200); // establish recoverable identity

    for (let i = 0; i < 5; i++) {
      expect((await recover(P, '888888', demoEvent.id, atkHeaders)).status, `guesser #${i + 1}`).toBe(400);
    }
    // Reset the per-IP window only — the per-caller counter lives in the store
    __resetJoinRateLimiterForTests();
    expect((await recover(P, c, demoEvent.id, atkHeaders)).status,
      'the guesser is locked out even with the correct code (non-oracle)').toBe(400);

    const record = recordOf(P, 'Victim')!;
    expect(record.uses, 'the guesser never consumed a use').toBe(1); // only the holder's verify
    const rec = await recover(P, c, demoEvent.id, vicHeaders);
    expect(rec.status, 'the legitimate caller still recovers — record was never destroyed').toBe(200);
    expect(record.uses, 'successful recovery consumed exactly one use').toBe(2);
  });

  // ── T-15.7 — cross-event attempts cannot affect unrelated records ────────
  it('T-15.7: cross-event attempts cannot affect another event\'s record', async () => {
    const P = '+260975700001';
    const tVic = await join('Victim');
    const c = await codeFor(tVic, P);
    const tAtk = await join('Attacker', EV_Y);

    for (let i = 0; i < 5; i++) {
      expect((await verify(tAtk, P, '444444', EV_Y)).status, `cross-event wrong #${i + 1}`).toBe(400);
    }
    expect((await recover(P, '444444', EV_Y)).status, 'cross-event recover guess').toBe(400);

    const record = recordOf(P, 'Victim')!;
    expect(record.attempts, 'cross-event attempts must not count against the demo-event record').toBe(0);
    expect(record.uses, 'cross-event attempts must not consume uses').toBe(0);
    expect((await verify(tVic, P, c)).status, 'the demo-event code must still work').toBe(200);
  });

  // ── T-15.8 — TA-3 lock consumes nothing; same-phone re-verify works ──────
  it('T-15.8: the identity lock refuses rotation without consuming attempts or uses', async () => {
    const P1 = '+260975800001';
    const P3 = '+260975800003';
    const t = await join('Locked');
    const c1 = await codeFor(t, P1);
    expect((await verify(t, P1, c1)).status).toBe(200);
    expect((await intent(t, 'k1')).status).toBe(201); // now locked

    const c3 = await codeFor(t, P3);
    const rot = await verify(t, P3, c3);
    expect(rot.status, 'rotation must be refused while active').toBe(409);
    expect(rot.json.code).toBe('IDENTITY_BINDING_LOCKED');
    const record = recordOf(P3, 'Locked')!;
    expect(record.attempts, 'the lock must not burn attempts').toBe(0);
    expect(record.uses, 'the lock must not burn uses').toBe(0);

    expect((await verify(t, P1, c1)).status, 'same-phone re-verification remains functional').toBe(200);
  });

  // ── T-15.9 — preserved: four-use maximum per issued code ─────────────────
  it('T-15.9: the four-use limit remains enforced', async () => {
    const P = '+260975900001';
    const t = await join('User');
    const c = await codeFor(t, P);
    for (let i = 1; i <= 4; i++) {
      expect((await verify(t, P, c)).status, `use #${i} must succeed`).toBe(200);
    }
    const fifth = await verify(t, P, c);
    expect(fifth.status, 'the fifth use must be refused').toBe(429);
    expect(fifth.json.code).toBe('OTP_USE_LIMIT_REACHED');
  });
});

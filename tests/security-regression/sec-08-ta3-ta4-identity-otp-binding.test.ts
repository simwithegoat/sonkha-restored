import { describe, it, expect, beforeEach, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'http';
import { contributionsRouter } from '../../server/routes/contributions';
import { guestsRouter, __resetJoinRateLimiterForTests } from '../../server/routes/guests';
import { inMemoryStore, seedDefaultEventIfNeeded } from '../../server/db';
import { createGuestSession, hashPhone } from '../../server/auth';
import type { SonkhaEvent } from '../../server/types';

/**
 * SEC-08 (Task 13) — TA-3 / TA-4 remediation regression tests. ADDITIVE.
 *
 * TA-3 — immutable-while-active verified identity: a session may change its
 *   verified phone identity ONLY with zero active contributions (pending +
 *   accepted, existing quota semantics); same-phone re-verification stays
 *   idempotent; recovery and new-session creation are preserved.
 *
 * TA-4 — OTP binding: codes are bound to their issuing EVENT (verify-otp and
 *   recover) and to the REQUESTING SESSION (verify-otp only — recover is
 *   new-device by design). Task 15 (F-1/F-4): every failure response is the
 *   same non-oracle body as invalid/expired codes; a requester's own wrong
 *   codes count toward the five-failure lockout on their OWN record, while
 *   foreign sessions and unauthenticated recovery attempts can neither burn
 *   another record's attempts/uses nor destroy it (asserted here and in
 *   sec-09).
 */

describe('SEC-08 (Task 13): TA-3 identity binding + TA-4 OTP binding', () => {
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
    demoEvent = seedDefaultEventIfNeeded();
    inMemoryStore.events.set(EV_Y, { ...(demoEvent as object), id: EV_Y, name: 'Event Y' } as SonkhaEvent);
  });

  async function post(path: string, body: unknown) {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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

  const recover = (phone: string, otp: string, eventId: string = demoEvent.id) =>
    post('/api/guest/recover', { eventId, phoneNumber: phone, otp });

  const intent = (token: string, key: string, eventId: string = demoEvent.id) =>
    post('/api/contributions/upload-intent', {
      eventId, token, idempotencyKey: key, fileName: 'p.jpg', mimeType: 'image/jpeg', byteSize: 100,
    });

  const remove = (token: string, contributionId: string) =>
    post(`/api/contributions/${contributionId}/remove`, { token });

  // ── T-3.1 — rotation escape is refused while contributions are active ────
  it('T-3.1: identity change with active contributions is refused; sibling quota stays shared', async () => {
    const P1 = '+260973100001', P2 = '+260973100002';
    const tA = await join('A');
    const c1 = await codeFor(tA, P1);
    expect((await verify(tA, P1, c1)).status).toBe(200);
    for (let i = 0; i < 20; i++) expect((await intent(tA, `a${i}`)).status).toBe(201);
    expect((await intent(tA, 'over')).json.code).toBe('GUEST_LIMIT_REACHED');

    const rec = await recover(P1, c1); // use2 — legitimate mint while A holds P1
    expect(rec.status).toBe(200);
    const tB = rec.json.token as string;

    const c2 = await codeFor(tA, P2);
    const rot = await verify(tA, P2, c2); // the attack move
    expect(rot.status, 'identity change must be refused with 20 active contributions').toBe(409);
    expect(rot.json.code).toBe('IDENTITY_BINDING_LOCKED');

    const b = await intent(tB, 'b1');
    expect(b.status, 'sibling must remain inside the shared P1 budget').toBe(429);
    expect(b.json.code).toBe('GUEST_LIMIT_REACHED');
  });

  // ── T-3.2 — rotation chains cannot form ──────────────────────────────────
  it('T-3.2: chained rotation attempts are refused at every step', async () => {
    const P1 = '+260973200001', P2 = '+260973200002', P3 = '+260973200003';
    const tA = await join('Chain');
    const c1 = await codeFor(tA, P1);
    expect((await verify(tA, P1, c1)).status).toBe(200);
    for (let i = 0; i < 20; i++) await intent(tA, `a${i}`);
    const tB1 = (await recover(P1, c1)).json.token as string;

    for (const [P, label] of [[P2, 'P2'], [P3, 'P3']] as const) {
      const c = await codeFor(tA, P);
      const r = await verify(tA, P, c);
      expect(r.status, `switch to ${label} must be refused`).toBe(409);
      expect(r.json.code).toBe('IDENTITY_BINDING_LOCKED');
    }
    expect((await intent(tB1, 'b1')).status, 'no sibling gains a fresh budget from a refused chain').toBe(429);
  });

  // ── T-3.3 — same-phone re-verification is idempotent ─────────────────────
  it('T-3.3: same-phone re-verification stays 200 and quota aggregation is unchanged', async () => {
    const P = '+260973300001';
    const tA = await join('Idem');
    const c = await codeFor(tA, P);
    expect((await verify(tA, P, c)).status).toBe(200);
    expect((await verify(tA, P, c)).status, 'same-phone re-verify must remain idempotent').toBe(200);

    for (let i = 0; i < 20; i++) await intent(tA, `a${i}`);
    const tB = (await recover(P, c)).json.token as string;
    const b = await intent(tB, 'b1');
    expect(b.status, 're-verification must not split the aggregate').toBe(429);
  });

  // ── T-3.4 — account correction with zero active contributions ────────────
  it('T-3.4: identity change is allowed once the session holds zero active contributions', async () => {
    const P1 = '+260973400001', P2 = '+260973400002';
    const tA = await join('Corrector');
    const c1 = await codeFor(tA, P1);
    expect((await verify(tA, P1, c1)).status).toBe(200);

    // Three active contributions block the change; deleting them (existing
    // quota semantics: rejected/deleted never count) unblocks it.
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await intent(tA, `a${i}`)).json.contributionId as string);
    const c2 = await codeFor(tA, P2);
    expect((await verify(tA, P2, c2)).status, 'blocked while 3 active').toBe(409);
    for (const id of ids) expect((await remove(tA, id)).status).toBe(200);
    expect((await verify(tA, P2, c2)).status, 'allowed at zero active contributions').toBe(200);

    const sess = inMemoryStore.guestSessions.values().next().value as { phoneNumberHash?: string };
    expect(sess.phoneNumberHash).toBe(hashPhone(P2));
  });

  // ── T-3.5 — legitimate recovery and shared-budget regression ─────────────
  it('T-3.5: recovery, session continuity and shared-budget semantics are preserved', async () => {
    const P = '+260973500001';
    const tA = await join('Recoverer');
    const c = await codeFor(tA, P);
    expect((await verify(tA, P, c)).status).toBe(200);
    for (let i = 0; i < 20; i++) await intent(tA, `a${i}`);

    const rec = await recover(P, c); // legitimate mint
    expect(rec.status).toBe(200);
    const tB = rec.json.token as string;
    expect((await intent(tB, 'b1')).status, 'recovered sibling shares the budget').toBe(429);

    const first = inMemoryStore.contributions.values().next().value as { id: string };
    expect((await remove(tA, first.id)).status).toBe(200);
    expect((await intent(tB, 'b2')).status, 'removing one photo frees exactly one shared slot').toBe(201);

    // Multi-device continuity: both tokens remain valid
    for (const t of [tA, tB]) {
      const me = await fetch(`${base}/api/guest/me?eventId=${demoEvent.id}`, { headers: { Authorization: `Bearer ${t}` } });
      expect(me.status).toBe(200);
    }
  });

  // ── T-4.1 — cross-event verification is rejected (non-oracle) ────────────
  it('T-4.1: a code issued in one event cannot verify in another (same non-oracle error)', async () => {
    const P = '+260974100001';
    const tX = await join('X');
    const c = await codeFor(tX, P); // record bound to demoEvent
    const tY = await join('Y', EV_Y);

    const cross = await verify(tY, P, c, EV_Y);
    expect(cross.status).toBe(400);

    const wrong = await verify(tX, P, '000000'); // ordinary wrong code
    expect(wrong.status).toBe(400);
    expect(cross.json, 'cross-event failure must be indistinguishable from a wrong code').toEqual(wrong.json);
  });

  // ── T-4.2 — cross-event recovery is rejected even with a matched session ─
  it('T-4.2: a code issued in one event cannot recover in another (matched session present)', async () => {
    const P = '+260974200001';
    const tX = await join('X');
    const c = await codeFor(tX, P); // record bound to demoEvent

    // A PRIOR verified session for the same phone exists in EV_Y (direct test
    // setup) — isolating the event binding from the matched-session lookup.
    createGuestSession(EV_Y, 'Prior', { phoneNumberHash: hashPhone(P), isVerified: true });
    const before = inMemoryStore.guestSessions.size;

    const r = await recover(P, c, EV_Y);
    expect(r.status).toBe(400);
    expect(r.json.error).toBe('Invalid or expired verification code.');
    expect(inMemoryStore.guestSessions.size, 'no session may be minted').toBe(before);
  });

  // ── T-4.3 — requesting-session binding for verify-otp ────────────────────
  it('T-4.3: only the requesting session can use a verification code (non-oracle; foreign attempts burn neither attempts nor uses)', async () => {
    const P = '+260974300001';
    const tVic = await join('Victim');
    const tAtk = await join('Attacker');
    const c = await codeFor(tVic, P); // requested by the VICTIM session

    const claim = await verify(tAtk, P, c);
    expect(claim.status, 'a foreign session must not claim the identity').toBe(400);
    const wrong = await verify(tAtk, P, '000000');
    expect(claim.json, 'session-mismatch failure must look like a wrong code').toEqual(wrong.json);

    const atkSession = Array.from(inMemoryStore.guestSessions.values()).find(s => s.displayName === 'Attacker')!;
    expect(atkSession.phoneNumberHash, 'attacker identity must stay unset').toBeUndefined();

    // Task 15 (F-4): "no burn" is ASSERTED for both counters — foreign
    // attempts burn neither attempts nor uses on the victim's record.
    const vicSession = Array.from(inMemoryStore.guestSessions.values()).find(s => s.displayName === 'Victim')!;
    const record = inMemoryStore.guestRecoveries.get(`${hashPhone(P)}|${demoEvent.id}|${vicSession.id}`)!;
    expect(record.attempts, 'foreign attempts must not count against the victim record').toBe(0);
    expect(record.uses, 'foreign attempts must not consume victim uses').toBe(0);

    // The legitimate holder still succeeds
    expect((await verify(tVic, P, c)).status, 'victim verification must survive the failed claims').toBe(200);
  });

  // ── T-4.4 — legitimate same-session flow is preserved ────────────────────
  it('T-4.4: same-session request → verify → recover works end to end', async () => {
    const P = '+260974400001';
    const tA = await join('Legit');
    const c = await codeFor(tA, P);
    expect((await verify(tA, P, c)).status).toBe(200);
    const rec = await recover(P, c);
    expect(rec.status).toBe(200);
    const me = await fetch(`${base}/api/guest/me?eventId=${demoEvent.id}`, {
      headers: { Authorization: `Bearer ${rec.json.token}` },
    });
    expect(me.status).toBe(200);
  });

  // ── T-4.5 — record shape: bindings + digest-only storage ─────────────────
  it('T-4.5: OTP records carry event + requesting-session bindings and only a digest', async () => {
    const P = '+260974500001';
    const tA = await join('Shape');
    const c = await codeFor(tA, P);
    const shapeSession = Array.from(inMemoryStore.guestSessions.values()).find(s => s.displayName === 'Shape')!;
    // Task 15 (F-1/F-2): the record is keyed by phone hash + event + session
    const record = inMemoryStore.guestRecoveries.get(`${hashPhone(P)}|${demoEvent.id}|${shapeSession.id}`)!;
    expect(record.eventId).toBe(demoEvent.id);
    expect(record.requestedSessionId, 'record must name the requesting session').toBe(shapeSession.id);
    expect(record.otpHash).toMatch(/^[a-f0-9]{64}$/);
    expect(record.otpHash).not.toBe(c);
  });

  // ── T-4.6 — token/event layering stays enforced under verify-otp ─────────
  it('T-4.6: a session from one event cannot verify under another event id (401)', async () => {
    const P = '+260974600001';
    const tX = await join('X');
    const c = await codeFor(tX, P);
    const r = await verify(tX, P, c, EV_Y); // token belongs to demoEvent
    expect(r.status, 'token-event binding must fire before any OTP logic').toBe(401);
  });
});

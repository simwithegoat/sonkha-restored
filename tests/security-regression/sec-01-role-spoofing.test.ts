import { describe, it, expect, beforeEach, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'http';
import { contributionsRouter } from '../../server/routes/contributions';
import { inMemoryStore, seedDefaultEventIfNeeded } from '../../server/db';
import { createGuestSession } from '../../server/auth';
import type { SonkhaEvent } from '../../server/types';

/**
 * SEC-01 — Role spoofing regression tests (revision 2).
 *
 * Security boundary under test:
 *   - Organizer/contributor role supplied in the request body must NEVER grant
 *     privileges (server must derive roles itself, or reject the request).
 *   - A body-only `guestSessionId` must NEVER authenticate a guest identity:
 *     such requests are impersonation attempts and must be REJECTED with
 *     401/403. A successful response is NOT an acceptable outcome — the
 *     previous "safe degradation" allowance (2xx with the forged id dropped)
 *     was a false-pass condition and has been removed.
 *   - The distinction between a forged session ID and a valid authenticated
 *     guest session must be preserved: requests presenting the real secret
 *     token issued by `createGuestSession` must continue to work and bind to
 *     their own session (regression guards SEC-01.2c / SEC-01.3d).
 *   - Unauthorized contribution removal must be rejected.
 *   - Per-guest quotas must not be bypassable via forged role fields.
 *
 * These tests use the REAL Express routes, REAL `createGuestSession` and the
 * REAL in-memory store — nothing is mocked away. They are EXPECTED TO FAIL
 * against the vulnerable implementation except for the tests labelled
 * "regression guard" (see tests/security-regression/README.md).
 *
 * Assertion style (audited): privilege outcomes are checked on the STORE, not
 * just the response body, so a response that merely hides privileged fields
 * cannot pass. Identity-forgery tests are STRICT: 401/403 only.
 */

describe('SEC-01: body-supplied roles and identities must never grant privileges', () => {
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

  async function uploadIntent(body: Record<string, unknown>) {
    return fetch(`${base}/upload-intent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: demoEvent.id, ...body }),
    });
  }

  async function confirm(contributionId: string, body: Record<string, unknown>) {
    return fetch(`${base}/${contributionId}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async function remove(contributionId: string, body: Record<string, unknown>) {
    return fetch(`${base}/${contributionId}/remove`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  /** Create a real, accepted contribution through the real pipeline. */
  async function createAcceptedContribution(token: string, key: string): Promise<string> {
    const intent = await uploadIntent({
      token,
      idempotencyKey: key,
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      byteSize: 631,
    });
    expect(intent.status).toBe(201);
    const { contributionId } = await intent.json();
    const ok = await confirm(contributionId, {
      token,
      fileDataUrl:
        'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==',
      width: 1,
      height: 1,
    });
    expect(ok.status).toBe(200);
    return contributionId;
  }

  it('SEC-01.1: organizer/contributor role in the request body must never grant organizer privileges', async () => {
    const res = await uploadIntent({
      organizerRole: 'owner',
      contributorRole: 'owner',
      userId: 'usr-owner-001',
      idempotencyKey: 'sec01-1-spoofed-owner',
      fileName: 'spoof.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
    });

    if (res.status === 200 || res.status === 201) {
      // Safe degradation is acceptable ONLY if the privilege genuinely does not
      // exist in the authoritative store — a response that merely hides the
      // privileged fields must not pass.
      const body = await res.json();
      expect(body.contributionId, 'SEC-01.1: a created contribution must be identifiable').toBeTruthy();
      const contrib = inMemoryStore.contributions.get(body.contributionId);
      expect(contrib, 'SEC-01.1: a 2xx must correspond to a real stored contribution').toBeTruthy();
      expect(
        ['guest', undefined],
        'SEC-01.1: a body-supplied organizerRole/contributorRole must be ignored — the contribution must be attributed as guest at most (store-level check)'
      ).toContain(contrib!.contributorRole);
      expect(
        contrib!.userId,
        'SEC-01.1: the request must not be attributed to the organizer identity (no stolen owner userId)'
      ).not.toBe('usr-owner-001');
      expect(contrib!.userId, 'SEC-01.1: the request must not inherit the event ownerId').not.toBe(demoEvent.ownerId);
    } else {
      expect(
        [401, 403],
        'SEC-01.1: privileged role claims without valid authentication must be rejected'
      ).toContain(res.status);
    }
  });

  it('SEC-01.2: a body-only guestSessionId must never authenticate a guest identity (fabricated id)', async () => {
    const forgedId = 'guest-session-forged-0001';
    const before = inMemoryStore.contributions.size;
    const res = await uploadIntent({
      guestSessionId: forgedId, // identity claim WITHOUT the session secret token
      contributorName: 'Spoofed Guest',
      idempotencyKey: 'sec01-2-forged-session',
      fileName: 'spoof.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
    });

    expect(
      [401, 403],
      'SEC-01.2: unauthenticated requests carrying a fabricated body-only guestSessionId must be REJECTED with 401/403 — a 2xx response (even one that drops the forged id) is a failed boundary'
    ).toContain(res.status);
    expect(
      inMemoryStore.contributions.size,
      'SEC-01.2: a rejected impersonation attempt must not create a contribution'
    ).toBe(before);
    const boundToForged = Array.from(inMemoryStore.contributions.values()).filter(
      (c) => c.guestSessionId === forgedId
    );
    expect(boundToForged.length, 'SEC-01.2: no contribution may ever bind to a forged session id').toBe(0);
  });

  it('SEC-01.2b: a body-only victim session id must not attach contributions to another guest', async () => {
    const victim = createGuestSession(demoEvent.id, 'Victim Guest');
    const before = Array.from(inMemoryStore.contributions.values()).filter(
      (c) => c.guestSessionId === victim.session.id
    ).length;
    const res = await uploadIntent({
      guestSessionId: victim.session.id, // stolen id, but NO victim token
      idempotencyKey: 'sec01-2b-hijack',
      fileName: 'spoof.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
    });

    expect(
      [401, 403],
      'SEC-01.2b: unauthenticated requests carrying a victim body-only guestSessionId must be REJECTED with 401/403 — session hijacking must never succeed (or degrade silently)'
    ).toContain(res.status);
    const after = Array.from(inMemoryStore.contributions.values()).filter(
      (c) => c.guestSessionId === victim.session.id
    ).length;
    expect(after, 'SEC-01.2b: no contribution may be attached to the victim session').toBe(before);
  });

  it('SEC-01.2c: a valid authenticated guest session (real token) still binds to its own session (regression guard)', async () => {
    const guest = createGuestSession(demoEvent.id, 'Real Guest');
    const res = await uploadIntent({
      token: guest.token, // the real secret issued by createGuestSession
      idempotencyKey: 'sec01-2c-valid-token',
      fileName: 'real.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
    });

    // This guard preserves the forged-vs-valid distinction: tightening SEC-01.2
    // must not break the legitimate token-authenticated guest flow.
    expect([200, 201], 'SEC-01.2c: a valid guest token must still be accepted').toContain(res.status);
    const body = await res.json();
    const contrib = inMemoryStore.contributions.get(body.contributionId);
    expect(contrib?.guestSessionId, 'SEC-01.2c: a valid token must bind the contribution to its own session').toBe(
      guest.session.id
    );
    expect(contrib?.contributorRole).toBe('guest');
  });

  it('SEC-01.3: contribution removal with a spoofed organizer role must be rejected', async () => {
    const guest = createGuestSession(demoEvent.id, 'Photo Owner');
    const contributionId = await createAcceptedContribution(guest.token, 'sec01-3-own-photo');

    const res = await remove(contributionId, { organizerRole: 'owner' }); // no token at all

    expect(
      [401, 403],
      'SEC-01.3: organizerRole in the body must not authorize deletion without a real session'
    ).toContain(res.status);
    expect(
      inMemoryStore.contributions.get(contributionId)?.state,
      'SEC-01.3: rejected removal must not change contribution state'
    ).toBe('accepted');
  });

  it('SEC-01.3b: another guest must not be able to remove someone else’s photo (regression guard)', async () => {
    const owner = createGuestSession(demoEvent.id, 'Photo Owner');
    const contributionId = await createAcceptedContribution(owner.token, 'sec01-3b-own-photo');
    const other = createGuestSession(demoEvent.id, 'Other Guest');

    const res = await remove(contributionId, { token: other.token });

    expect(
      [401, 403],
      'SEC-01.3b: a different guest session must be rejected'
    ).toContain(res.status);
    expect(inMemoryStore.contributions.get(contributionId)?.state).toBe('accepted');
  });

  it('SEC-01.3c: contribution removal with a body-only guestSessionId must be rejected', async () => {
    const owner = createGuestSession(demoEvent.id, 'Photo Owner');
    const contributionId = await createAcceptedContribution(owner.token, 'sec01-3c-own-photo');

    const res = await remove(contributionId, { guestSessionId: owner.session.id }); // id only, no token

    expect(
      [401, 403],
      'SEC-01.3c: knowing (or guessing) a session id must not authorize deletion'
    ).toContain(res.status);
    expect(inMemoryStore.contributions.get(contributionId)?.state).toBe('accepted');
  });

  it('SEC-01.3d: the author’s real token must still remove their own photo (regression guard)', async () => {
    const owner = createGuestSession(demoEvent.id, 'Photo Owner');
    const contributionId = await createAcceptedContribution(owner.token, 'sec01-3d-own-photo');

    const res = await remove(contributionId, { token: owner.token });

    // This guard preserves the forged-vs-valid distinction for removal:
    // hardening SEC-01.3 must not lock the legitimate author out.
    expect(res.status, 'SEC-01.3d: the author removing their own photo must succeed').toBe(200);
    expect(inMemoryStore.contributions.get(contributionId)?.state).toBe('deleted');
  });

  it('SEC-01.4: per-guest quota must not be bypassable through forged role fields', async () => {
    // Real guest session at its quota limit (1 photo)
    demoEvent.maxContributionsPerGuest = 1;
    const guest = createGuestSession(demoEvent.id, 'Quota Guest');
    await createAcceptedContribution(guest.token, 'sec01-4-fill-quota');
    const before = inMemoryStore.contributions.size;

    // Second upload from the SAME guest token, but claiming organizer role in the body
    const res = await uploadIntent({
      token: guest.token,
      organizerRole: 'owner',
      contributorRole: 'owner',
      idempotencyKey: 'sec01-4-quota-bypass',
      fileName: 'extra.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
    });

    expect(
      [401, 403, 429],
      'SEC-01.4: a guest whose quota is full must not gain access by forging role fields — expect rejection (401/403) or GUEST_LIMIT_REACHED (429); a 2xx means the quota was bypassed'
    ).toContain(res.status);
    if (res.status === 429) {
      const body = await res.json();
      expect(body.code).toBe('GUEST_LIMIT_REACHED');
    } else {
      expect(
        inMemoryStore.contributions.size,
        'SEC-01.4: a rejected quota-bypass attempt must not create a contribution'
      ).toBe(before);
    }
    const active = Array.from(inMemoryStore.contributions.values()).filter(
      (c) => c.guestSessionId === guest.session.id && (c.state === 'accepted' || c.state === 'pending_upload')
    );
    expect(active.length, 'SEC-01.4: the guest must remain at or below the quota').toBeLessThanOrEqual(1);
  });
});

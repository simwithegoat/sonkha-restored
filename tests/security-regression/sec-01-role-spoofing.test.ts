import { describe, it, expect, beforeEach, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'http';
import { contributionsRouter } from '../../server/routes/contributions';
import { inMemoryStore, seedDefaultEventIfNeeded } from '../../server/db';
import { createGuestSession } from '../../server/auth';
import type { SonkhaEvent } from '../../server/types';

/**
 * SEC-01 — Role spoofing regression tests.
 *
 * Security boundary under test:
 *   - Organizer/contributor role supplied in the request body must NEVER grant
 *     privileges (server must derive roles itself, or reject the request).
 *   - A body-only `guestSessionId` must NEVER authenticate a guest identity.
 *   - Unauthorized contribution removal must be rejected.
 *   - Per-guest quotas must not be bypassable via forged role fields.
 *
 * These tests use the REAL Express routes, REAL `createGuestSession` and the
 * REAL in-memory store — nothing is mocked away. They are EXPECTED TO FAIL
 * against the vulnerable implementation (see tests/security-regression/README.md).
 *
 * Implementation-agnostic by design: where a future authentication mechanism
 * is unknown, each assertion accepts either outright rejection (401/403) or
 * safe degradation (request treated strictly as an unprivileged guest).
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
      const body = await res.json();
      const contrib = inMemoryStore.contributions.get(body.contributionId);
      expect(
        contrib?.contributorRole,
        'SEC-01.1: a body-supplied organizerRole/contributorRole must be ignored — the contribution must be attributed as guest at most'
      ).toBe('guest');
    } else {
      expect(
        [401, 403],
        'SEC-01.1: privileged role claims without valid authentication must be rejected'
      ).toContain(res.status);
    }
  });

  it('SEC-01.2: a body-only guestSessionId must never authenticate a guest identity (fabricated id)', async () => {
    const forgedId = 'guest-session-forged-0001';
    const res = await uploadIntent({
      guestSessionId: forgedId,
      contributorName: 'Spoofed Guest',
      idempotencyKey: 'sec01-2-forged-session',
      fileName: 'spoof.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
    });

    if (res.status === 200 || res.status === 201) {
      const body = await res.json();
      const contrib = inMemoryStore.contributions.get(body.contributionId);
      expect(
        contrib?.guestSessionId,
        'SEC-01.2: a body-supplied guestSessionId must not be trusted as an identity — no contribution may bind to a forged session id'
      ).not.toBe(forgedId);
    } else {
      expect(
        [401, 403],
        'SEC-01.2: requests establishing identity from the body alone must be rejected'
      ).toContain(res.status);
    }
  });

  it('SEC-01.2b: a body-only victim session id must not attach contributions to another guest', async () => {
    const victim = createGuestSession(demoEvent.id, 'Victim Guest');
    const res = await uploadIntent({
      guestSessionId: victim.session.id, // stolen id, but NO victim token
      idempotencyKey: 'sec01-2b-hijack',
      fileName: 'spoof.jpg',
      mimeType: 'image/jpeg',
      byteSize: 100,
    });

    if (res.status === 200 || res.status === 201) {
      const body = await res.json();
      const contrib = inMemoryStore.contributions.get(body.contributionId);
      expect(
        contrib?.guestSessionId,
        'SEC-01.2b: without the victim token, uploads must not be attributed to the victim session'
      ).not.toBe(victim.session.id);
    } else {
      expect([401, 403], 'SEC-01.2b: hijack attempt must be rejected').toContain(res.status);
    }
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

    expect(res.status, 'SEC-01.3b: a different guest session must be rejected with 403').toBe(403);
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

  it('SEC-01.4: per-guest quota must not be bypassable through forged role fields', async () => {
    // Real guest session at its quota limit (1 photo)
    demoEvent.maxContributionsPerGuest = 1;
    const guest = createGuestSession(demoEvent.id, 'Quota Guest');
    await createAcceptedContribution(guest.token, 'sec01-4-fill-quota');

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
      'SEC-01.4: a guest whose quota is full must not gain access by forging role fields — expect rejection (401/403) or GUEST_LIMIT_REACHED (429)'
    ).toContain(res.status);
    if (res.status === 429) {
      const body = await res.json();
      expect(body.code).toBe('GUEST_LIMIT_REACHED');
    }
    const active = Array.from(inMemoryStore.contributions.values()).filter(
      (c) => c.guestSessionId === guest.session.id && (c.state === 'accepted' || c.state === 'pending_upload')
    );
    expect(active.length, 'SEC-01.4: the guest must remain at or below the quota').toBeLessThanOrEqual(1);
  });
});

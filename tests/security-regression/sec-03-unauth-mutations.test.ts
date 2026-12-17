import { describe, it, expect, beforeEach, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'http';
import { eventsRouter } from '../../server/routes/events';
import { inMemoryStore, seedDefaultEventIfNeeded } from '../../server/db';
import type { SonkhaEvent } from '../../server/types';

/**
 * SEC-03 — Unauthenticated event creation & mutation regression tests.
 *
 * Security boundary under test: every event-mutating endpoint must reject
 * unauthenticated requests with 401/403 AND must not mutate the store.
 *
 * Implementation-agnostic by design: these tests do NOT prescribe tokens,
 * sessions, JWTs or any particular authentication mechanism — only that the
 * boundary holds. See tests/security-regression/README.md for the list of
 * authenticated-authorization tests that must still be written once an
 * authentication implementation exists.
 *
 * EXPECTED TO FAIL against the vulnerable implementation.
 */

describe('SEC-03: unauthenticated event creation and mutation must be rejected', () => {
  let server: http.Server;
  let base: string;
  let demoEvent: SonkhaEvent;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/events', eventsRouter);
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const address = server.address();
        if (address && typeof address !== 'string') {
          base = `http://127.0.0.1:${address.port}/api/events`;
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
    inMemoryStore.contributions.clear();
    inMemoryStore.activityLogs.length = 0;
    demoEvent = seedDefaultEventIfNeeded();
  });

  function post(path: string, body: Record<string, unknown>) {
    return fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  it('SEC-03.1: unauthenticated event creation must be rejected', async () => {
    const res = await post('/', { name: 'Unauthenticated Create' });

    expect(
      [401, 403],
      'SEC-03.1: creating events must require authentication'
    ).toContain(res.status);
    const created = Array.from(inMemoryStore.events.values()).find(
      (e) => e.name === 'Unauthenticated Create'
    );
    expect(created, 'SEC-03.1: a rejected creation must not write to the store').toBeUndefined();
  });

  it('SEC-03.2: unauthenticated event mutation (PATCH settings) must be rejected and must not mutate', async () => {
    const res = await fetch(`${base}/${demoEvent.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hijacked Name', visibility: 'public' }),
    });

    expect(
      [401, 403],
      'SEC-03.2: event settings may only be changed by an authenticated, authorized actor'
    ).toContain(res.status);
    expect(
      inMemoryStore.events.get(demoEvent.id)?.name,
      'SEC-03.2: a rejected PATCH must not change the event'
    ).toBe('Kafue Sunset Gathering');
  });

  it('SEC-03.3: unauthenticated event status changes must be rejected and must not mutate', async () => {
    const res = await post(`/${demoEvent.id}/status`, { targetStatus: 'completed' });

    expect(
      [401, 403],
      'SEC-03.3: concluding/reopening events must require organizer authentication'
    ).toContain(res.status);
    expect(
      inMemoryStore.events.get(demoEvent.id)?.status,
      'SEC-03.3: a rejected status change must not alter event state'
    ).toBe('live');
  });

  it('SEC-03.4: unauthenticated album extensions must be rejected and must not mutate', async () => {
    const before = inMemoryStore.events.get(demoEvent.id)?.expiresAt;
    const res = await post(`/${demoEvent.id}/extend`, { days: 365 });

    expect(
      [401, 403],
      'SEC-03.4: extending an album must require organizer authentication'
    ).toContain(res.status);
    expect(
      inMemoryStore.events.get(demoEvent.id)?.expiresAt,
      'SEC-03.4: a rejected extension must not move the expiry date'
    ).toBe(before);
  });

  it('SEC-03.5: unauthenticated manager modifications must be rejected and must not write', async () => {
    const before = inMemoryStore.managers.size;
    const res = await post(`/${demoEvent.id}/managers`, {
      email: 'attacker@evil.example',
      name: 'Attacker',
    });

    expect(
      [401, 403],
      'SEC-03.5: adding managers must require owner authentication'
    ).toContain(res.status);
    expect(
      inMemoryStore.managers.size,
      'SEC-03.5: a rejected manager addition must not create a membership record'
    ).toBe(before);
  });

  it('SEC-03.6: unauthenticated creation with a client-supplied id must not overwrite a stored event', async () => {
    // Regression vector moved from tests/event-creation.test.ts (revision 2):
    // an unauthenticated attacker must never overwrite an existing event by
    // re-supplying its client-chosen id. (Duplicate-id COLLISION semantics for
    // authenticated creation are deferred — see the skipped placeholders in
    // tests/event-creation.test.ts.)
    inMemoryStore.events.set('dup-evt-001', { ...demoEvent, id: 'dup-evt-001', name: 'First Version', accessCode: 'DUP-0001' });
    const before = inMemoryStore.events.size;

    const res = await post('/', { id: 'dup-evt-001', name: 'Hijacked Version' });

    expect(
      [401, 403],
      'SEC-03.6: unauthenticated event creation must be rejected (401/403)'
    ).toContain(res.status);
    expect(
      inMemoryStore.events.get('dup-evt-001')?.name,
      'SEC-03.6: a rejected creation must not overwrite the stored event'
    ).toBe('First Version');
    expect(inMemoryStore.events.size, 'SEC-03.6: a rejected creation must not add events').toBe(before);
  });

  it('SEC-03.7: unauthenticated creation using a custom access code must not hijack the code mapping', async () => {
    // Regression vector moved from tests/event-creation.test.ts (revision 2):
    // an unauthenticated attacker must never register or redirect an access
    // code. (Duplicate-code COLLISION semantics for authenticated creation are
    // deferred — see the skipped placeholders in tests/event-creation.test.ts.)
    inMemoryStore.events.set('seeded-evt-a', { ...demoEvent, id: 'seeded-evt-a', name: 'Seeded Event A' });
    inMemoryStore.accessCodes.set('TWIN-1111', 'seeded-evt-a');
    const before = inMemoryStore.events.size;

    const res = await post('/', { name: 'Twin Event B', accessCode: 'TWIN-1111' });

    expect(
      [401, 403],
      'SEC-03.7: unauthenticated event creation must be rejected (401/403)'
    ).toContain(res.status);
    expect(
      inMemoryStore.accessCodes.get('TWIN-1111'),
      'SEC-03.7: a rejected creation must not hijack the access-code mapping'
    ).toBe('seeded-evt-a');
    expect(inMemoryStore.events.size, 'SEC-03.7: a rejected creation must not add events').toBe(before);
  });
});

import { describe, it, expect, beforeEach, beforeAll, afterAll, afterEach, vi } from 'vitest';
import express from 'express';
import http from 'http';
import { eventsRouter } from '../server/routes/events';
import { inMemoryStore, seedDefaultEventIfNeeded } from '../server/db';

/**
 * Sonkha Event Creation Workflow — API-level test suite.
 *
 * Architecture note (intentional): event creation currently persists ONLY to
 * server-side in-memory storage (inMemoryStore) and browser localStorage
 * (devStorage). There is NO Supabase persistence in the current code path.
 * These tests document that reality and must not be rewritten to imply a
 * database backend exists until one is actually implemented.
 *
 * Security note: this suite CHARACTERIZES current behaviour, including
 * unauthenticated event creation. It describes the system as it is, not as it
 * should be: the normative creation/mutation security boundary lives in
 * tests/security-regression/ (SEC-03, expected red until enforced). When an
 * authentication mechanism lands, the unauthenticated fixtures used throughout
 * this file must be reworked — do NOT treat their current expectations as a
 * security contract.
 *
 * Rate-limit note: GET /api/events/by-code/:code is throttled at 20 requests
 * per minute per IP. All requests in this file come from 127.0.0.1 and share
 * one limiter instance; the by-code calls below are budgeted to stay under 20.
 * Exceedance behaviour is covered separately in event-access-rate-limit.test.ts.
 */

describe('Sonkha Event Creation Workflow (API)', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/events', eventsRouter);

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const address = server.address();
        if (address && typeof address !== 'string') {
          baseUrl = `http://127.0.0.1:${address.port}/api/events`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  beforeEach(() => {
    inMemoryStore.events.clear();
    inMemoryStore.accessCodes.clear();
    inMemoryStore.contributions.clear();
    inMemoryStore.activityLogs.length = 0;
    seedDefaultEventIfNeeded();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function postEvent(body: Record<string, unknown>): Promise<Response> {
    return fetch(`${baseUrl}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  // ---------------------------------------------------------------------------
  // 1. Valid event creation
  // ---------------------------------------------------------------------------
  it('creates a valid event, registers it in the in-memory store and returns 201', async () => {
    const res = await postEvent({ name: 'Kitwe Graduation Party' });

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.event).toBeDefined();
    expect(body.event.name).toBe('Kitwe Graduation Party');

    // Stored in the in-memory store (NOT a database)
    const stored = inMemoryStore.events.get(body.event.id);
    expect(stored).toBeDefined();
    expect(stored?.name).toBe('Kitwe Graduation Party');

    // Access code is registered and resolvable
    expect(body.event.accessCode).toBeDefined();
    expect(inMemoryStore.accessCodes.get(body.event.accessCode)).toBe(body.event.id);
  });

  // ---------------------------------------------------------------------------
  // 7. Correct event response structure
  // ---------------------------------------------------------------------------
  it('returns the documented event response structure with derived timestamps', async () => {
    const res = await postEvent({ name: 'Response Shape Event' });
    const { event } = await res.json();

    const expectedKeys = [
      'id', 'ownerId', 'name', 'description', 'coverImageUrl', 'eventDate',
      'timeZone', 'visibility', 'status', 'albumStatus', 'albumDurationDays',
      'openedAt', 'expiresAt', 'gracePeriodDays', 'hardCapacity', 'overflowBuffer',
      'maxContributionsPerGuest', 'capacityPurchasePolicy', 'accessCode',
      'createdAt', 'updatedAt',
    ];
    for (const key of expectedKeys) {
      expect(event).toHaveProperty(key);
    }

    // Generated id is a UUID
    expect(event.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

    // Lifecycle fields
    expect(event.status).toBe('live');
    expect(event.albumStatus).toBe('active');
    expect(event.gracePeriodDays).toBe(30);

    // expiresAt = openedAt + albumDurationDays (90 by default)
    const opened = new Date(event.openedAt).getTime();
    const expires = new Date(event.expiresAt).getTime();
    expect(Math.abs(expires - opened - 90 * 24 * 60 * 60 * 1000)).toBeLessThan(5000);
    expect(new Date(event.createdAt).toISOString()).toBe(event.createdAt);
    expect(new Date(event.updatedAt).toISOString()).toBe(event.updatedAt);
  });

  it('accepts a client-supplied event id (contract used by the creation wizard)', async () => {
    const res = await postEvent({ id: 'evt-custom-123', name: 'Custom Id Event' });
    const { event } = await res.json();

    expect(event.id).toBe('evt-custom-123');
    expect(inMemoryStore.events.get('evt-custom-123')?.name).toBe('Custom Id Event');
  });

  // ---------------------------------------------------------------------------
  // 2. Missing or invalid event names
  // ---------------------------------------------------------------------------
  it('rejects a missing event name with 400', async () => {
    const res = await postEvent({});
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Event name is required.');
  });

  it('rejects empty and whitespace-only event names with 400', async () => {
    for (const name of ['', '   ', '\t\n']) {
      const res = await postEvent({ name });
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe('Event name is required.');
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Event creation with optional fields
  // ---------------------------------------------------------------------------
  it('applies documented defaults when optional fields are omitted', async () => {
    const res = await postEvent({ name: 'Defaults Event' });
    const { event } = await res.json();

    expect(event.description).toBe('');
    expect(event.timeZone).toBe('Africa/Lusaka');
    expect(event.visibility).toBe('public');
    expect(event.albumDurationDays).toBe(90);
    expect(event.hardCapacity).toBe(5000);
    expect(event.overflowBuffer).toBe(500);
    expect(event.maxContributionsPerGuest).toBe(20);
    expect(event.capacityPurchasePolicy).toBe('owner_and_selected');
    expect(event.coverImageUrl).toContain('images.unsplash.com');
  });

  it('honours explicitly provided optional fields', async () => {
    const res = await postEvent({
      name: 'Fully Loaded Event',
      description: 'A private celebration',
      timeZone: 'Europe/London',
      visibility: 'private',
      albumDurationDays: 30,
      hardCapacity: 100,
      overflowBuffer: 10,
      maxContributionsPerGuest: 5,
      capacityPurchasePolicy: 'all_managers',
      coverImageUrl: 'https://example.com/cover.jpg',
      endDate: '2027-01-01T00:00:00.000Z',
    });
    const { event } = await res.json();

    expect(event.description).toBe('A private celebration');
    expect(event.timeZone).toBe('Europe/London');
    expect(event.visibility).toBe('private');
    expect(event.albumDurationDays).toBe(30);
    expect(event.hardCapacity).toBe(100);
    expect(event.overflowBuffer).toBe(10);
    expect(event.maxContributionsPerGuest).toBe(5);
    expect(event.capacityPurchasePolicy).toBe('all_managers');
    expect(event.coverImageUrl).toBe('https://example.com/cover.jpg');
    expect(event.endDate).toBe('2027-01-01T00:00:00.000Z');

    // Expiry scales with the custom duration
    const opened = new Date(event.openedAt).getTime();
    const expires = new Date(event.expiresAt).getTime();
    expect(Math.abs(expires - opened - 30 * 24 * 60 * 60 * 1000)).toBeLessThan(5000);
  });

  it('falls back to an eventType-derived description when none is provided', async () => {
    const res = await postEvent({ name: 'Fallback Description Event', eventType: 'Graduation' });
    const { event } = await res.json();
    expect(event.description).toBe('Graduation event album on Sonkha');
  });

  it('coerces unknown visibility values to public', async () => {
    const res = await postEvent({ name: 'Weird Visibility Event', visibility: 'banana' });
    const { event } = await res.json();
    expect(event.visibility).toBe('public');
  });

  // ---------------------------------------------------------------------------
  // 4. Access-code generation and uniqueness
  // ---------------------------------------------------------------------------
  it('generates deterministic PREFIX-#### codes from the event name (Math.random stubbed)', async () => {
    // generateEventCode: letters of the name (first 4, uppercased) + '-' + floor(1000 + random*9000)
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // -> 5500

    const res = await postEvent({ name: 'Kitwe Graduation Party' });
    const { event } = await res.json();
    expect(event.accessCode).toBe('KITW-5500');

    // Resolvable through the by-code endpoint (1 lookup)
    const lookup = await fetch(`${baseUrl}/by-code/KITW-5500`);
    expect(lookup.status).toBe(200);
    const found = await lookup.json();
    expect(found.event.id).toBe(event.id);
  });

  it('falls back to the SNK prefix when the event name contains no letters', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // -> 5500
    const res = await postEvent({ name: '2026' });
    const { event } = await res.json();
    expect(event.accessCode).toBe('SNK-5500');
  });

  it('honours custom access codes (>=3 chars), uppercased, with unhyphenated alias', async () => {
    const res = await postEvent({ name: 'Custom Code Event', accessCode: ' my-code-42 ' });
    const { event } = await res.json();
    expect(event.accessCode).toBe('MY-CODE-42');

    // Exact and case-insensitive resolution (2 lookups)
    for (const code of ['MY-CODE-42', 'my-code-42']) {
      const lookup = await fetch(`${baseUrl}/by-code/${encodeURIComponent(code)}`);
      expect(lookup.status).toBe(200);
      const found = await lookup.json();
      expect(found.event.id).toBe(event.id);
    }

    // Unhyphenated alias is registered directly in the lookup map
    expect(inMemoryStore.accessCodes.get('MYCODE42')).toBe(event.id);
  });

  it('resolves generated codes without hyphens (tolerant lookup)', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const res = await postEvent({ name: 'Kitwe Graduation Party' });
    const { event } = await res.json();

    const lookup = await fetch(`${baseUrl}/by-code/kitw5500`); // no hyphen, lowercase
    expect(lookup.status).toBe(200);
    const found = await lookup.json();
    expect(found.event.id).toBe(event.id);
  });

  it('generates distinct, independently resolvable codes for different events', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1); // -> 1900
    const resA = await postEvent({ name: 'Mansa Festival A' });
    const { event: eventA } = await resA.json();

    vi.spyOn(Math, 'random').mockReturnValue(0.9); // -> 9100
    const resB = await postEvent({ name: 'Mansa Festival B' });
    const { event: eventB } = await resB.json();

    expect(eventA.accessCode).toBe('MANS-1900');
    expect(eventB.accessCode).toBe('MANS-9100');
    expect(eventA.accessCode).not.toBe(eventB.accessCode);

    // Each code resolves to its own event (2 lookups)
    const lookupA = await fetch(`${baseUrl}/by-code/MANS-1900`);
    const foundA = await lookupA.json();
    expect(foundA.event.id).toBe(eventA.id);

    const lookupB = await fetch(`${baseUrl}/by-code/MANS-9100`);
    const foundB = await lookupB.json();
    expect(foundB.event.id).toBe(eventB.id);
  });

  // ---------------------------------------------------------------------------
  // 8. Event retrieval by access code
  // ---------------------------------------------------------------------------
  it('returns 404 with the documented message for unknown codes', async () => {
    const res = await fetch(`${baseUrl}/by-code/ZZZZ-9999`);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toBe('Event PIN or code not found. Please verify with your event host.');
  });

  it('resolves event name substrings as a documented lookup fallback', async () => {
    // The by-code endpoint falls back to matching the event id or name substring
    const res = await fetch(`${baseUrl}/by-code/SUNSET`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.event.name).toBe('Kafue Sunset Gathering');
  });

  it('retrieves events by id with contribution counters', async () => {
    const created = await postEvent({ name: 'Retrieval Event' });
    const { event } = await created.json();

    const res = await fetch(`${baseUrl}/${event.id}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.event.id).toBe(event.id);
    expect(body.event.acceptedCount).toBe(0);
    expect(body.event.pendingCount).toBe(0);
    expect(typeof body.event.daysRemaining).toBe('number');
    expect(typeof body.event.timeRemainingLabel).toBe('string');
    expect(body.event.isExpired).toBe(false);

    const missing = await fetch(`${baseUrl}/nope-does-not-exist`);
    expect(missing.status).toBe(404);
    const err = await missing.json();
    expect(err.error).toBe('Event not found.');
  });

  // ---------------------------------------------------------------------------
  // 5. Duplicate event handling — deferred to a later authenticated phase
  // (Security Regression Package 01, revision 2).
  //
  // The unauthenticated-creation SECURITY boundary (client-supplied ids and
  // custom access codes must not be honoured without authentication) is
  // covered by tests/security-regression/sec-03-unauth-mutations.test.ts
  // (SEC-03.6 / SEC-03.7, expected to fail until the boundary is enforced).
  //
  // The collision SEMANTICS below can only be characterized honestly once
  // authenticated event creation exists (characterizing the current
  // unauthenticated behaviour here would re-pin the insecure contract and
  // contradict SEC-03), so the coverage is preserved as skipped placeholders
  // for the authenticated test phase instead of being asserted now.
  // ---------------------------------------------------------------------------
  it.skip('deferred (authenticated phase): re-using a client-supplied id must not silently overwrite a stored event (define the conflict contract first)', async () => {
    // Once authenticated creation exists: create an event with a client-supplied
    // id twice as the SAME organizer and assert either a conflict response or
    // an explicit, authorized overwrite — and that a DIFFERENT organizer can
    // never overwrite it. Unauthenticated attempts are covered by SEC-03.6 in
    // tests/security-regression/sec-03-unauth-mutations.test.ts.
  });

  it.skip('deferred (authenticated phase): duplicate custom access codes must not hijack the code mapping (define the conflict contract first)', async () => {
    // Once authenticated creation exists: two organizers requesting the same
    // custom access code must get conflict handling or documented precedence,
    // and lookup-by-code must never be redirected by an unauthorized party.
    // Unauthenticated attempts are covered by SEC-03.7.
  });

  it('documents current behaviour: openingMode is ignored by the API (events are always created live)', async () => {
    const res = await postEvent({ name: 'Scheduled Thing', openingMode: 'scheduled' });
    const { event } = await res.json();
    expect(event.status).toBe('live');
  });

  // ---------------------------------------------------------------------------
  // 10. Regression: listing endpoint shape
  // ---------------------------------------------------------------------------
  it('lists events enriched with album metadata (regression)', async () => {
    await postEvent({ name: 'Listed Event' });

    const res = await fetch(`${baseUrl}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.events)).toBe(true);

    const demo = body.events.find((e: any) => e.name === 'Kafue Sunset Gathering');
    expect(demo).toBeDefined();
    expect(typeof demo.acceptedCount).toBe('number');
    expect(typeof demo.daysRemaining).toBe('number');
    expect(typeof demo.timeRemainingLabel).toBe('string');
    expect(typeof demo.isExpired).toBe('boolean');

    expect(body.events.some((e: any) => e.name === 'Listed Event')).toBe(true);
  });

  // ---------------------------------------------------------------------------
  // 9. Server-restart behaviour — in-memory volatility (safe, simulated by
  //    re-importing the server modules with a fresh module registry).
  //    Documents that created events do NOT survive a restart.
  // ---------------------------------------------------------------------------
  it('loses created events on server restart while demo data is re-seeded (no database persistence)', async () => {
    // Create an event on the running instance
    const created = await postEvent({ name: 'Perishable Event' });
    const { event } = await created.json();
    expect(inMemoryStore.events.has(event.id)).toBe(true);

    // Simulate a restart: fresh module registry => fresh inMemoryStore
    vi.resetModules();
    const freshDb = await import('../server/db');
    const freshEventsModule = await import('../server/routes/events');

    const app2 = express();
    app2.use(express.json());
    app2.use('/api/events', freshEventsModule.eventsRouter);
    const server2: http.Server = await new Promise((resolve) => {
      const s = app2.listen(0, () => resolve(s));
    });
    const address2 = server2.address();
    const base2 = typeof address2 === 'object' && address2
      ? `http://127.0.0.1:${address2.port}/api/events`
      : '';

    try {
      // The created event is gone — it only ever lived in process memory
      expect(freshDb.inMemoryStore.events.has(event.id)).toBe(false);
      expect(freshDb.inMemoryStore.contributions.size).toBe(0);

      const gone = await fetch(`${base2}/${event.id}`);
      expect(gone.status).toBe(404);

      // Demo data is re-seeded on boot
      const demo = await fetch(`${base2}/by-code/SONKHA-2026`);
      expect(demo.status).toBe(200);
      const demoBody = await demo.json();
      expect(demoBody.event.name).toBe('Kafue Sunset Gathering');
    } finally {
      await new Promise<void>((resolve) => server2.close(() => resolve()));
    }
  });
});

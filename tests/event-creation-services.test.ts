import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { api } from '../src/services/api';
import { devStorage, safeStorage } from '../src/services/devStorage';

/**
 * Sonkha Event Creation — client service layer tests.
 *
 * Covers:
 *  - src/services/api.ts: HTTP client behaviour for event creation and
 *    access-code lookup, including API failure handling (network errors,
 *    server errors, non-JSON error bodies).
 *  - src/services/devStorage.ts: the browser-localStorage persistence layer
 *    used by EventCreationWizard / CreateEventModal (in-memory fallback in
 *    Node). This layer is the client-side "database" of the current
 *    architecture — it is NOT Supabase.
 */

describe('api.createEvent / api.getEventByCode (HTTP client)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function stubFetchOnce(response: {
    ok: boolean;
    status?: number;
    jsonBody?: unknown;
    jsonThrows?: boolean;
  }) {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: response.ok,
      status: response.status ?? (response.ok ? 200 : 500),
      json: response.jsonThrows
        ? vi.fn().mockRejectedValue(new Error('invalid json'))
        : vi.fn().mockResolvedValue(response.jsonBody ?? {}),
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('posts the event payload as JSON to /api/events and returns the parsed response', async () => {
    const payload = { id: 'evt-1', name: 'Client Event', accessCode: 'CLIE-1111' };
    const fetchMock = stubFetchOnce({ ok: true, jsonBody: { event: payload } });

    const result = await api.createEvent(payload);

    expect(result).toEqual({ event: payload });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/events');
    expect(options.method).toBe('POST');
    expect(options.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(options.body)).toEqual(payload);
  });

  it('surfaces the server error message when creation fails', async () => {
    stubFetchOnce({ ok: false, status: 400, jsonBody: { error: 'Event name is required.' } });

    await expect(api.createEvent({ name: '' })).rejects.toThrow('Event name is required.');
  });

  it('falls back to a generic message when the error body is not JSON', async () => {
    stubFetchOnce({ ok: false, status: 500, jsonThrows: true });

    await expect(api.createEvent({ name: 'X' })).rejects.toThrow('Failed to create event');
  });

  it('propagates network failures during creation', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('network down'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.createEvent({ name: 'X' })).rejects.toThrow('network down');
  });

  it('returns the event on successful access-code lookup', async () => {
    const event = { id: 'evt-2', name: 'Lookup Event' };
    const fetchMock = stubFetchOnce({ ok: true, jsonBody: { event } });

    const result = await api.getEventByCode('LOOK-2222');

    expect(result).toEqual({ event });
    const [url] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/events/by-code/LOOK-2222');
  });

  it('throws the server message when the access code is not found', async () => {
    stubFetchOnce({
      ok: false,
      status: 404,
      jsonBody: { error: 'Event PIN or code not found. Please verify with your event host.' },
    });

    await expect(api.getEventByCode('NOPE-0000')).rejects.toThrow(
      'Event PIN or code not found. Please verify with your event host.'
    );
  });

  it('falls back to the documented message when the lookup error body is not JSON', async () => {
    stubFetchOnce({ ok: false, status: 500, jsonThrows: true });

    await expect(api.getEventByCode('NOPE-0000')).rejects.toThrow('Event code not found');
  });
});

describe('devStorage event persistence (localStorage layer with in-memory fallback)', () => {
  beforeEach(() => {
    safeStorage.clear();
  });

  afterEach(() => {
    safeStorage.clear();
    vi.restoreAllMocks();
  });

  const basePayload = {
    name: 'Stored Event',
    eventType: 'Wedding',
    eventDate: '2026-12-20T10:00:00.000Z',
    timeZone: 'Africa/Lusaka',
    coverImageUrl: 'https://example.com/cover.jpg',
    visibility: 'public' as const,
    hardCapacity: 5000,
    maxContributionsPerGuest: 20,
    albumDurationDays: 90,
    openingMode: 'open_now' as const,
  };

  it('persists a created event with a custom access code and returns the dev event shape', () => {
    const created = devStorage.saveEvent({ ...basePayload, customAccessCode: 'custom-99' });

    expect(created.id).toMatch(/^dev-evt-/);
    expect(created.accessCode).toBe('CUSTOM-99'); // custom codes are uppercased
    expect(created.status).toBe('live'); // openingMode 'open_now'
    expect(created.albumStatus).toBe('active');
    expect(created.isDevPlaceholder).toBe(true);
    expect(created.shareLink).toContain('?code=CUSTOM-99');
    expect(new Date(created.createdAt).toISOString()).toBe(created.createdAt);

    // Round-trips through storage lookups
    const events = devStorage.getEvents();
    expect(events.some((e) => e.id === created.id)).toBe(true);
    expect(devStorage.getEventById(created.id)?.name).toBe('Stored Event');

    // Code lookup is case-insensitive and hyphen-tolerant
    expect(devStorage.getEventByCode('custom-99')?.id).toBe(created.id);
    expect(devStorage.getEventByCode('CUSTOM99')?.id).toBe(created.id);
  });

  it('generates eventType-based codes (3-letter prefix) when no custom code is given', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.2); // floor(1000 + 0.2*9000) = 2800
    const created = devStorage.saveEvent({ ...basePayload, eventType: 'wedding' });
    expect(created.accessCode).toBe('WED-2800');
  });

  it('falls back to the SNK prefix when eventType yields no letters', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // -> 5500
    const created = devStorage.saveEvent({ ...basePayload, eventType: '2026' });
    expect(created.accessCode).toBe('SNK-5500');
  });

  it("creates drafts when openingMode is not 'open_now'", () => {
    const created = devStorage.saveEvent({ ...basePayload, openingMode: 'scheduled' });
    expect(created.status).toBe('draft');
    expect(created.albumStatus).toBe('active');
  });

  it('records the created event in recent events as owner', () => {
    const created = devStorage.saveEvent({ ...basePayload });
    const recents = devStorage.getRecentEvents();
    const entry = recents.find((r) => r.id === created.id);
    expect(entry).toBeDefined();
    expect(entry?.role).toBe('owner');
    expect(entry?.accessCode).toBe(created.accessCode);
  });

  it('safeStorage falls back to in-memory storage outside the browser (Node)', () => {
    // In the vitest node environment there is no window.localStorage;
    // the memory fallback must still round-trip values.
    safeStorage.setItem('probe-key', 'probe-value');
    expect(safeStorage.getItem('probe-key')).toBe('probe-value');
    safeStorage.removeItem('probe-key');
    expect(safeStorage.getItem('probe-key')).toBeNull();
  });
});

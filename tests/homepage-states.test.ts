import { describe, it, expect, beforeEach } from 'vitest';
import { devStorage, SonkhaDevEvent, RecentEventEntry, HostUser } from '../src/services/devStorage';

describe('Sonkha Homepage States & Returning-User Experience', () => {
  beforeEach(() => {
    // Clear storage for fresh test isolation
    devStorage.clearRecentEvents();
    devStorage.clearHostSession();
  });

  it('correctly identifies a first-time visitor when no session or recents exist', () => {
    const recents = devStorage.getRecentEvents();
    const host = devStorage.getHostSession();

    expect(recents).toEqual([]);
    expect(host).toBeNull();

    // Determine state
    const userState = host
      ? 'host'
      : recents.length > 0
      ? 'returning_guest'
      : 'first_time';

    expect(userState).toBe('first_time');
  });

  it('correctly identifies a returning guest and retains event details with photo counts', () => {
    const entry: RecentEventEntry = {
      id: 'test-event-1',
      name: 'Victoria & Chen Wedding',
      eventType: 'wedding',
      accessCode: 'VIC-CHEN',
      role: 'guest',
      lastVisited: Date.now(),
      eventDate: '2026-10-25T12:00:00Z',
      status: 'live',
      albumStatus: 'open',
      acceptedCount: 14,
      coverImageUrl: '',
      isLocalDev: true,
    };

    devStorage.addRecentEvent(entry);

    const recents = devStorage.getRecentEvents();
    expect(recents.length).toBe(1);
    expect(recents[0].name).toBe('Victoria & Chen Wedding');
    expect(recents[0].role).toBe('guest');
    expect(recents[0].acceptedCount).toBe(14);
    expect(recents[0].status).toBe('live');

    const host = devStorage.getHostSession();
    const userState = host
      ? 'host'
      : recents.length > 0
      ? 'returning_guest'
      : 'first_time';

    expect(userState).toBe('returning_guest');
  });

  it('correctly identifies a returning host with hosted events', () => {
    const hostUser: HostUser = {
      id: 'host-123',
      email: 'organizer@sonkha.app',
      name: 'Organizer Alex',
      role: 'owner',
      createdAt: new Date().toISOString(),
    };
    devStorage.setHostSession(hostUser);

    const savedHost = devStorage.getHostSession();
    expect(savedHost).not.toBeNull();
    expect(savedHost?.email).toBe('organizer@sonkha.app');

    // Add an event hosted by this user
    const event: SonkhaDevEvent = {
      id: 'host-evt-1',
      name: 'Lusaka Tech Gala',
      eventType: 'corporate',
      eventDate: '2026-11-01T18:00:00Z',
      timeZone: 'Africa/Lusaka',
      coverImageUrl: '',
      visibility: 'public',
      hardCapacity: 5000,
      maxContributionsPerGuest: 20,
      albumDurationDays: 90,
      openingMode: 'open_now',
      status: 'live',
      albumStatus: 'open',
      accessCode: 'TECH-2026',
      shareLink: 'https://sonkha.app/?code=TECH-2026',
      ownerEmail: 'organizer@sonkha.app',
      createdAt: new Date().toISOString(),
      isDevPlaceholder: true,
    };
    devStorage.saveEvent(event);

    const allEvents = devStorage.getEvents();
    const hostEvents = allEvents.filter(e => e.ownerEmail === hostUser.email);
    expect(hostEvents.length).toBeGreaterThanOrEqual(1);
  });

  it('supports distinguishing completed vs live vs closed album statuses', () => {
    const liveEntry: RecentEventEntry = {
      id: 'live-evt',
      name: 'Live Celebration',
      eventType: 'party',
      accessCode: 'LIVE-01',
      role: 'guest',
      lastVisited: Date.now(),
      status: 'live',
      albumStatus: 'open',
      acceptedCount: 25,
      coverImageUrl: '',
      isLocalDev: true,
    };
    const closedEntry: RecentEventEntry = {
      id: 'closed-evt',
      name: 'Closed Past Event',
      eventType: 'birthday',
      accessCode: 'CLOSED-01',
      role: 'guest',
      lastVisited: Date.now(),
      status: 'completed',
      albumStatus: 'closed',
      acceptedCount: 88,
      coverImageUrl: '',
      isLocalDev: true,
    };

    devStorage.addRecentEvent(liveEntry);
    devStorage.addRecentEvent(closedEntry);

    const recents = devStorage.getRecentEvents();
    expect(recents.length).toBe(2);

    const liveMatch = recents.find(e => e.id === 'live-evt');
    const closedMatch = recents.find(e => e.id === 'closed-evt');

    expect(liveMatch?.albumStatus).toBe('open');
    expect(closedMatch?.albumStatus).toBe('closed');
  });

  it('guest session can be created and checked to return directly to album', () => {
    const eventId = 'wedding-event-777';
    // Before attending
    expect(devStorage.getGuestSession(eventId)).toBeNull();

    // Guest attends
    const session = devStorage.createGuestSession(eventId);
    expect(session).toBeDefined();
    expect(session.eventId).toBe(eventId);

    // Returning later
    const existing = devStorage.getGuestSession(eventId);
    expect(existing).not.toBeNull();
    expect(existing?.id).toBe(session.id);
  });
});

/**
 * Sonkha Phase 1: Frontend Development Data Layer
 *
 * This modular store separates UI components from persistence.
 * In Phase 1, data is stored in browser localStorage with clearly labelled development indicators.
 * In Phase 2, this layer will be replaced / augmented with Supabase client bindings:
 *   - supabase.from('events').insert(...)
 *   - supabase.from('guest_sessions').upsert(...)
 *   - supabase.storage.from('covers').upload(...)
 */

import { EventDetails, ContributionItem } from './api';

export const SAMPLE_CELEBRATION_MOMENTS: Array<Omit<ContributionItem, 'id' | 'eventId'>> = [
  {
    contributorName: 'Mwamba K.',
    caption: 'Toast to the new beginnings! 🥂',
    createdAt: new Date(Date.now() - 120000).toISOString(),
    acceptedAt: new Date(Date.now() - 120000).toISOString(),
    width: 1200,
    height: 900,
    mediaUrl: 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1000&q=80',
    thumbnailUrl: 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=400&q=80',
    isOwn: false,
  },
  {
    contributorName: 'Thandiwe M.',
    caption: 'Best smiles at table 4! ❤️',
    createdAt: new Date(Date.now() - 360000).toISOString(),
    acceptedAt: new Date(Date.now() - 360000).toISOString(),
    width: 1200,
    height: 900,
    mediaUrl: 'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&w=1000&q=80',
    thumbnailUrl: 'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&w=400&q=80',
    isOwn: false,
  },
  {
    contributorName: 'Chipo & Friends',
    caption: 'Sunset light hitting the terrace perfectly ✨',
    createdAt: new Date(Date.now() - 720000).toISOString(),
    acceptedAt: new Date(Date.now() - 720000).toISOString(),
    width: 1200,
    height: 900,
    mediaUrl: 'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=1000&q=80',
    thumbnailUrl: 'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=400&q=80',
    isOwn: false,
  },
  {
    contributorName: 'Uncle Ben',
    caption: 'The dance floor is officially open! 🕺',
    createdAt: new Date(Date.now() - 1440000).toISOString(),
    acceptedAt: new Date(Date.now() - 1440000).toISOString(),
    width: 1200,
    height: 900,
    mediaUrl: 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=1000&q=80',
    thumbnailUrl: 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=400&q=80',
    isOwn: false,
  },
  {
    contributorName: 'Sarah M.',
    caption: 'The cake cutting moment 🎂',
    createdAt: new Date(Date.now() - 2400000).toISOString(),
    acceptedAt: new Date(Date.now() - 2400000).toISOString(),
    width: 1200,
    height: 900,
    mediaUrl: 'https://images.unsplash.com/photo-1464366400600-7168b8af9bc3?auto=format&fit=crop&w=1000&q=80',
    thumbnailUrl: 'https://images.unsplash.com/photo-1464366400600-7168b8af9bc3?auto=format&fit=crop&w=400&q=80',
    isOwn: false,
  },
  {
    contributorName: 'You (Host)',
    caption: 'Welcome everyone! Gather every moment 🎉',
    createdAt: new Date(Date.now() - 3600000).toISOString(),
    acceptedAt: new Date(Date.now() - 3600000).toISOString(),
    width: 1200,
    height: 900,
    mediaUrl: 'https://images.unsplash.com/photo-1544077960-604201fe74bc?auto=format&fit=crop&w=1000&q=80',
    thumbnailUrl: 'https://images.unsplash.com/photo-1544077960-604201fe74bc?auto=format&fit=crop&w=400&q=80',
    isOwn: true,
  },
];

export interface SonkhaDevEvent {
  id: string;
  name: string;
  eventType: string;
  description?: string;
  eventDate: string;
  endDate?: string;
  timeZone: string;
  coverImageUrl: string;
  isCustomCover?: boolean;
  visibility: 'public' | 'private';
  hardCapacity: number;
  maxContributionsPerGuest: number;
  albumDurationDays: number;
  openingMode: 'open_now' | 'scheduled' | 'manual';
  status: 'draft' | 'scheduled' | 'live' | 'completed';
  albumStatus: 'active' | 'archived' | 'expired' | 'open' | 'closed';
  accessCode: string;
  shareLink: string;
  createdAt: string;
  isDevPlaceholder: true;
  ownerEmail?: string;
  managers?: Array<{
    email: string;
    name?: string;
    permissions: HostManagerPermission;
  }>;
}

export interface HostManagerPermission {
  canViewDashboard: boolean;
  canViewAlbum: boolean;
  canAddPhotos: boolean;
  canRemovePhotos: boolean;
  canDownloadPhotos: boolean;
  canDownloadFullAlbum: boolean;
  canManageEventStatus: boolean;
  canPurchaseCapacity: boolean;
}

export interface HostUser {
  id: string;
  email: string;
  name?: string;
  role: 'owner' | 'manager';
  createdAt: string;
}

export interface RecentEventEntry {
  id: string;
  name: string;
  eventType: string;
  accessCode: string;
  coverImageUrl: string;
  lastVisited: number;
  role: 'owner' | 'guest' | 'manager';
  isLocalDev: boolean;
  status?: 'draft' | 'scheduled' | 'live' | 'completed';
  albumStatus?: 'active' | 'archived' | 'expired' | 'open' | 'closed';
  acceptedCount?: number;
  eventDate?: string;
}

export interface GuestSession {
  id: string;
  sessionId: string;
  eventId: string;
  joinedAt: string;
  isAnonymous: boolean;
  displayName: string;
}

export function devEventToEventDetails(dev: SonkhaDevEvent): EventDetails {
  const existingContribs = devStorage.getContributions(dev.id) || [];
  return {
    id: dev.id,
    name: dev.name,
    description: dev.description || '',
    coverImageUrl: dev.coverImageUrl,
    eventDate: dev.eventDate,
    endDate: dev.endDate,
    timeZone: dev.timeZone,
    visibility: dev.visibility,
    status: dev.status === 'scheduled' ? 'draft' : dev.status,
    albumStatus: dev.albumStatus === 'archived' ? 'expired' : 'active',
    albumDurationDays: dev.albumDurationDays,
    hardCapacity: dev.hardCapacity,
    overflowBuffer: 500,
    maxContributionsPerGuest: dev.maxContributionsPerGuest,
    capacityPurchasePolicy: 'owner_and_selected',
    accessCode: dev.accessCode,
    acceptedCount: existingContribs.length,
    daysRemaining: dev.albumDurationDays,
    timeRemainingLabel: `${dev.albumDurationDays} days remaining`,
    isExpired: false,
  };
}

// Built-in Demo Events for Development Preview
export const SEED_DEV_EVENTS: SonkhaDevEvent[] = [
  {
    id: 'demo-kafue-sunset-001',
    name: 'Kafue Sunset Gathering',
    eventType: 'Parties',
    description: 'An intimate riverside gathering celebrating art, live music, and sunset moments along the Kafue.',
    eventDate: new Date().toISOString(),
    timeZone: 'Africa/Lusaka',
    coverImageUrl: 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1200&q=80',
    isCustomCover: false,
    visibility: 'public',
    hardCapacity: 5000,
    maxContributionsPerGuest: 20,
    albumDurationDays: 90,
    openingMode: 'open_now',
    status: 'live',
    albumStatus: 'active',
    accessCode: 'SONKHA-2026',
    shareLink: typeof window !== 'undefined' ? `${window.location.origin}/?code=SONKHA-2026` : 'https://sonkha.app/?code=SONKHA-2026',
    createdAt: new Date().toISOString(),
    isDevPlaceholder: true,
    ownerEmail: 'host@sonkha.app',
    managers: [
      {
        email: 'manager@sonkha.app',
        name: 'Event Coordinator',
        permissions: {
          canViewDashboard: true,
          canViewAlbum: true,
          canAddPhotos: true,
          canRemovePhotos: false,
          canDownloadPhotos: true,
          canDownloadFullAlbum: true,
          canManageEventStatus: false,
          canPurchaseCapacity: false,
        },
      },
    ],
  },
  {
    id: 'demo-wedding-002',
    name: "Mwamba & Thandiwe's Wedding Celebration",
    eventType: 'Wedding',
    description: 'Celebrating the union of Mwamba and Thandiwe. Share your photos and memories from table 1 to 20!',
    eventDate: new Date(Date.now() + 86400000 * 3).toISOString(),
    timeZone: 'Africa/Lusaka',
    coverImageUrl: 'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&w=1200&q=80',
    isCustomCover: false,
    visibility: 'public',
    hardCapacity: 5000,
    maxContributionsPerGuest: 25,
    albumDurationDays: 90,
    openingMode: 'manual',
    status: 'draft',
    albumStatus: 'active',
    accessCode: 'WED-2026',
    shareLink: typeof window !== 'undefined' ? `${window.location.origin}/?code=WED-2026` : 'https://sonkha.app/?code=WED-2026',
    createdAt: new Date().toISOString(),
    isDevPlaceholder: true,
    ownerEmail: 'mwamba@sonkha.app',
    managers: [
      {
        email: 'host@sonkha.app',
        name: 'Co-Host',
        permissions: {
          canViewDashboard: true,
          canViewAlbum: true,
          canAddPhotos: true,
          canRemovePhotos: true,
          canDownloadPhotos: true,
          canDownloadFullAlbum: true,
          canManageEventStatus: true,
          canPurchaseCapacity: true,
        },
      },
      {
        email: 'manager@sonkha.app',
        name: 'Media Manager',
        permissions: {
          canViewDashboard: true,
          canViewAlbum: true,
          canAddPhotos: true,
          canRemovePhotos: true,
          canDownloadPhotos: true,
          canDownloadFullAlbum: true,
          canManageEventStatus: false,
          canPurchaseCapacity: false,
        },
      },
    ],
  },
];

const LOCAL_STORAGE_KEY_EVENTS = 'sonkha_dev_events_v1';
const LOCAL_STORAGE_KEY_RECENTS = 'sonkha_recent_events_v1';
const LOCAL_STORAGE_KEY_HOST_SESSION = 'sonkha_host_session_v1';

const memoryStorage = new Map<string, string>();

export const safeStorage = {
  getItem(key: string): string | null {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const val = window.localStorage.getItem(key);
        if (val !== null) return val;
      } catch {
        // Fallback to memory
      }
    }
    return memoryStorage.get(key) || null;
  },
  setItem(key: string, val: string): void {
    memoryStorage.set(key, val);
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(key, val);
      } catch {
        // Ignored
      }
    }
  },
  removeItem(key: string): void {
    memoryStorage.delete(key);
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // Ignored
      }
    }
  },
  clear(): void {
    memoryStorage.clear();
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.clear();
      } catch {
        // Ignored
      }
    }
  },
};

export const devStorage = {
  /**
   * Host Authentication Session Management (Frontend Prototype)
   */
  getHostSession(): HostUser | null {
    try {
      const raw = safeStorage.getItem(LOCAL_STORAGE_KEY_HOST_SESSION);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  setHostSession(user: HostUser | null): void {
    try {
      if (user) {
        safeStorage.setItem(LOCAL_STORAGE_KEY_HOST_SESSION, JSON.stringify(user));
      } else {
        safeStorage.removeItem(LOCAL_STORAGE_KEY_HOST_SESSION);
      }
    } catch {
      // Ignored
    }
  },

  clearHostSession(): void {
    this.setHostSession(null);
  },

  /**
   * Return events owned by this host email
   */
  getEventsForHost(email: string): SonkhaDevEvent[] {
    const clean = email.trim().toLowerCase();
    const all = this.getEvents();
    const owned = all.filter(e => {
      if (e.ownerEmail && e.ownerEmail.toLowerCase() === clean) return true;
      if (clean === 'host@sonkha.app' && e.id === 'demo-kafue-sunset-001') return true;
      return false;
    });
    // If it's a new host account who hasn't created an event yet, return whatever they've created
    return owned;
  },

  /**
   * Return events where this email is listed as an authorized manager
   */
  getManagedEventsForHost(email: string): Array<{ event: SonkhaDevEvent; permissions: HostManagerPermission }> {
    const clean = email.trim().toLowerCase();
    const all = this.getEvents();
    const results: Array<{ event: SonkhaDevEvent; permissions: HostManagerPermission }> = [];
    for (const ev of all) {
      const match = ev.managers?.find(m => m.email.toLowerCase() === clean);
      if (match) {
        results.push({ event: ev, permissions: match.permissions });
      }
    }
    return results;
  },

  /**
   * Retrieve all events stored in browser development memory (including seeds)
   */
  getEvents(): SonkhaDevEvent[] {
    try {
      const stored = safeStorage.getItem(LOCAL_STORAGE_KEY_EVENTS);
      const userEvents: SonkhaDevEvent[] = stored ? JSON.parse(stored) : [];
      // Combine user events with seeds (avoiding ID collisions)
      const userIds = new Set(userEvents.map(e => e.id));
      const activeSeeds = SEED_DEV_EVENTS.filter(s => !userIds.has(s.id));
      return [...userEvents, ...activeSeeds];
    } catch {
      return SEED_DEV_EVENTS;
    }
  },

  /**
   * Save a newly created event into local development storage
   */
  saveEvent(
    data: Omit<SonkhaDevEvent, 'id' | 'createdAt' | 'isDevPlaceholder' | 'shareLink' | 'accessCode' | 'status' | 'albumStatus'> & {
      customAccessCode?: string;
    }
  ): SonkhaDevEvent {
    const id = `dev-evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const prefix = (data.eventType || 'SNK').slice(0, 3).toUpperCase().replace(/[^A-Z]/g, '') || 'SNK';
    const randomCode = Math.floor(1000 + Math.random() * 9000);
    const accessCode = data.customAccessCode?.trim().toUpperCase() || `${prefix}-${randomCode}`;

    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://sonkha.app';
    const shareLink = `${origin}/?code=${accessCode}`;

    const currentHost = this.getHostSession();
    const newEvent: SonkhaDevEvent = {
      ...data,
      id,
      accessCode,
      shareLink,
      status: data.openingMode === 'open_now' ? 'live' : 'draft',
      albumStatus: 'active',
      createdAt: new Date().toISOString(),
      isDevPlaceholder: true,
      ownerEmail: currentHost ? currentHost.email : 'host@sonkha.app',
    };

    try {
      const stored = safeStorage.getItem(LOCAL_STORAGE_KEY_EVENTS);
      const current: SonkhaDevEvent[] = stored ? JSON.parse(stored) : [];
      current.unshift(newEvent);
      safeStorage.setItem(LOCAL_STORAGE_KEY_EVENTS, JSON.stringify(current));
    } catch (err) {
      console.warn('Could not persist dev event to storage:', err);
    }

    // Automatically record to recent events as owner
    this.addRecentEvent({
      id: newEvent.id,
      name: newEvent.name,
      eventType: newEvent.eventType,
      accessCode: newEvent.accessCode,
      coverImageUrl: newEvent.coverImageUrl,
      lastVisited: Date.now(),
      role: 'owner',
      isLocalDev: true,
    });

    return newEvent;
  },

  /**
   * Look up an event by unique ID
   */
  getEventById(id: string): SonkhaDevEvent | null {
    const events = this.getEvents();
    return events.find(e => e.id === id) || null;
  },

  /**
   * Look up an event by access code (case-insensitive and tolerant of hyphens)
   */
  getEventByCode(rawCode: string): SonkhaDevEvent | null {
    const clean = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!clean) return null;

    const events = this.getEvents();
    return (
      events.find(e => {
        const eventClean = e.accessCode.replace(/[^A-Z0-9]/g, '').toUpperCase();
        return eventClean === clean || e.accessCode.toUpperCase() === rawCode.trim().toUpperCase();
      }) || null
    );
  },

  /**
   * Get recently visited events
   */
  getRecentEvents(): RecentEventEntry[] {
    try {
      const stored = safeStorage.getItem(LOCAL_STORAGE_KEY_RECENTS);
      if (stored) {
        const parsed: RecentEventEntry[] = JSON.parse(stored);
        // Enrich each recent entry with live status & photo count if event is in storage
        return parsed.map(entry => {
          const match = this.getEventById(entry.id) || this.getEventByCode(entry.accessCode);
          if (match) {
            const contribs = this.getContributions(match.id) || [];
            return {
              ...entry,
              status: match.status === 'scheduled' ? 'draft' : match.status,
              albumStatus: match.albumStatus === 'archived' ? 'closed' : (match.albumStatus || entry.albumStatus || 'open'),
              acceptedCount: contribs.length,
              eventDate: match.eventDate || entry.eventDate,
            };
          }
          return entry;
        });
      }
    } catch {
      // Ignored
    }
    // Return empty array for true first-time visitors
    return [];
  },

  /**
   * Add or update an event in recent history
   */
  addRecentEvent(entry: RecentEventEntry): void {
    try {
      const current = this.getRecentEvents();
      const filtered = current.filter(r => r.id !== entry.id && r.accessCode !== entry.accessCode);
      const updated = [{ ...entry, lastVisited: Date.now() }, ...filtered].slice(0, 8);
      safeStorage.setItem(LOCAL_STORAGE_KEY_RECENTS, JSON.stringify(updated));
    } catch (err) {
      console.warn('Could not update recents:', err);
    }
  },

  /**
   * Remove a single event from recents
   */
  removeRecentEvent(id: string): void {
    try {
      const current = this.getRecentEvents();
      const updated = current.filter(r => r.id !== id);
      safeStorage.setItem(LOCAL_STORAGE_KEY_RECENTS, JSON.stringify(updated));
    } catch (err) {
      console.warn('Could not delete recent entry:', err);
    }
  },

  /**
   * Clear all recent events
   */
  clearRecentEvents(): void {
    try {
      safeStorage.removeItem(LOCAL_STORAGE_KEY_RECENTS);
    } catch {
      // Ignored
    }
  },

  /**
   * Get contributions for a specific event
   */
  getContributions(eventId: string): ContributionItem[] {
    try {
      const stored = safeStorage.getItem(`sonkha_dev_contributions_${eventId}`);
      if (stored) {
        return JSON.parse(stored);
      }
    } catch {
      // Ignored
    }

    // Only the default demo event has sample photos if none exist
    if (eventId === 'demo-kafue-sunset-001') {
      return this.seedSampleContributions(eventId);
    }

    // Newly created events start with an empty album so real uploads can be tested
    return [];
  },

  /**
   * Reset / clear all contributions for a specific event
   */
  clearContributions(eventId: string): void {
    try {
      safeStorage.removeItem(`sonkha_dev_contributions_${eventId}`);
    } catch {
      // Ignored
    }
  },

  /**
   * Add a newly uploaded photo contribution to the dev event, deduplicating by ID
   */
  addContribution(eventId: string, item: ContributionItem): void {
    try {
      const existing = this.getContributions(eventId);
      const filtered = existing.filter(c => c.id !== item.id);
      const updated = [item, ...filtered];
      safeStorage.setItem(`sonkha_dev_contributions_${eventId}`, JSON.stringify(updated));
    } catch (err) {
      console.warn('Could not save contribution to dev storage:', err);
    }
  },

  /**
   * Remove a photo contribution from dev storage
   */
  removeContribution(eventId: string, contributionId: string): void {
    try {
      const existing = this.getContributions(eventId);
      const updated = existing.filter(c => c.id !== contributionId);
      safeStorage.setItem(`sonkha_dev_contributions_${eventId}`, JSON.stringify(updated));
    } catch (err) {
      console.warn('Could not remove contribution from dev storage:', err);
    }
  },

  /**
   * Seed sample celebration contributions for this event so host can preview album
   */
  seedSampleContributions(eventId: string): ContributionItem[] {
    const seeded: ContributionItem[] = SAMPLE_CELEBRATION_MOMENTS.map((moment, idx) => ({
      ...moment,
      id: `dev-contrib-${eventId}-${idx + 1}`,
      eventId,
    }));

    try {
      safeStorage.setItem(`sonkha_dev_contributions_${eventId}`, JSON.stringify(seeded));
    } catch {
      // Ignored
    }
    return seeded;
  },

  /**
   * Guest Session Management
   */
  getGuestToken(eventId: string): string | null {
    try {
      return safeStorage.getItem(`sonkha_guest_token_${eventId}`);
    } catch {
      return null;
    }
  },

  setGuestToken(eventId: string, token: string | null): void {
    try {
      if (token) {
        safeStorage.setItem(`sonkha_guest_token_${eventId}`, token);
      } else {
        safeStorage.removeItem(`sonkha_guest_token_${eventId}`);
      }
    } catch {
      // Ignored
    }
  },

  getGuestSession(eventId: string): GuestSession | null {
    try {
      const raw = safeStorage.getItem(`sonkha_guest_session_${eventId}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return {
        ...parsed,
        id: parsed.id || parsed.sessionId,
      };
    } catch {
      return null;
    }
  },

  createGuestSession(eventId: string, customName?: string, explicitId?: string): GuestSession {
    const existing = this.getGuestSession(eventId);
    if (existing) {
      if (customName && existing.displayName !== customName) {
        existing.displayName = customName;
        try {
          safeStorage.setItem(`sonkha_guest_session_${eventId}`, JSON.stringify(existing));
        } catch {
          // Ignored
        }
      }
      return existing;
    }

    const sid = explicitId || `guest-session-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const session: GuestSession = {
      id: sid,
      sessionId: sid,
      eventId,
      joinedAt: new Date().toISOString(),
      isAnonymous: true,
      displayName: customName?.trim() || 'Anonymous Guest',
    };

    try {
      safeStorage.setItem(`sonkha_guest_session_${eventId}`, JSON.stringify(session));
    } catch (e) {
      console.warn('Failed to save guest session:', e);
    }
    return session;
  },

  clearGuestSession(eventId: string): void {
    try {
      safeStorage.removeItem(`sonkha_guest_session_${eventId}`);
      safeStorage.removeItem(`sonkha_guest_token_${eventId}`);
    } catch {
      // Ignored
    }
  },
};

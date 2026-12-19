import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import type {
  SonkhaEvent,
  GuestSession,
  Contribution,
  ManagerPermissions,
  CapacityPurchase,
  ActivityLog,
  NotificationItem,
} from './types.ts';

// Check for live Supabase configuration
const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(
  supabaseUrl && 
  supabaseKey && 
  !supabaseUrl.includes('your-project') &&
  !supabaseKey.includes('your-service-role-key')
);

export let supabaseClient: SupabaseClient | null = null;
if (isSupabaseConfigured) {
  try {
    supabaseClient = createClient(supabaseUrl!, supabaseKey!);
    console.log('[Sonkha Database] Supabase client initialized with endpoint:', supabaseUrl);
  } catch (err) {
    console.warn('[Sonkha Database] Failed to initialize Supabase client:', err);
  }
} else {
  console.log('[Sonkha Database] Supabase credentials not fully configured. Operating in high-reliability In-Memory / Test Store mode.');
}

// ============================================================================
// ATOMIC IN-MEMORY ENGINE & STORE FOR IMMEDIATE OUT-OF-THE-BOX OPERATION & TESTS
// ============================================================================

// Task 15 (F-1/F-2): one OTP record per requesting guest session (see the
// StoreState field comments below for the full security semantics).
export interface GuestRecoveryRecord {
  eventId: string;
  phoneHash: string;
  otpHash: string;
  expiresAt: number;
  attempts: number;
  uses: number;
  requestedSessionId: string;
}

export interface StoreState {
  events: Map<string, SonkhaEvent>;
  accessCodes: Map<string, string>; // code -> eventId
  guestSessions: Map<string, GuestSession>;
  // Phase A.3 follow-up (RT-1): otpHash stores a salted DIGEST of the OTP
  // (never the plaintext). Task 15 (F-1/F-2): records are keyed by
  // phoneHash|eventId|sessionId — one record per requesting guest session, so
  // one requester can never overwrite, exhaust, or invalidate another
  // requester's record. `attempts` counts failed presentations by the OWNING
  // session via verify-otp (five failures destroy the owner's record — the
  // RT-1 brute-force lockout, preserved); `uses` counts successful
  // verification+recovery consumptions of THIS issued code (four-use maximum,
  // shared across both flows exactly as in the single-record model).
  guestRecoveries: Map<string, GuestRecoveryRecord>;
  // Task 15 (F-1): per-caller recovery attempt accounting, keyed
  // phoneHash|eventId|caller (resolved client IP). Unauthenticated /recover
  // guesses burn only the caller's own counter (five failures refuse that
  // caller, non-oracle) and can never destroy anyone's OTP record.
  recoveryAttempts: Map<string, { count: number; expiresAt: number }>;
  managers: Map<string, { id: string; eventId: string; email: string; name: string; permissions: ManagerPermissions }>;
  contributions: Map<string, Contribution>;
  mediaStorage: Map<string, { buffer: Buffer; mimeType: string; fileName: string }>;
  capacityPurchases: Map<string, CapacityPurchase>;
  activityLogs: ActivityLog[];
  notifications: NotificationItem[];
}

export const inMemoryStore: StoreState = {
  events: new Map(),
  accessCodes: new Map(),
  guestSessions: new Map(),
  guestRecoveries: new Map(),
  recoveryAttempts: new Map(),
  managers: new Map(),
  contributions: new Map(),
  mediaStorage: new Map(),
  capacityPurchases: new Map(),
  activityLogs: [],
  notifications: [],
};

// Seed an initial production-like demo event if none exists
export function seedDefaultEventIfNeeded(): SonkhaEvent {
  const existingEvent = Array.from(inMemoryStore.events.values())[0];
  if (existingEvent) return existingEvent;

  const demoId = 'e1a0b3c4-5d6e-7f8a-9b0c-1d2e3f4a5b6c';
  const accessCode = 'SONKHA-2026';
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000).toISOString();

  const event: SonkhaEvent = {
    id: demoId,
    ownerId: 'usr-owner-001',
    name: 'Kafue Sunset Gathering',
    description: 'Celebrating 2026 milestones under the Zambian sun. Snap and share candid memories from every table!',
    coverImageUrl: 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1200&q=80',
    eventDate: now.toISOString(),
    timeZone: 'Africa/Lusaka',
    visibility: 'public',
    status: 'live',
    albumStatus: 'active',
    albumDurationDays: 90,
    openedAt: now.toISOString(),
    expiresAt,
    gracePeriodDays: 30,
    hardCapacity: 5000,
    overflowBuffer: 500,
    maxContributionsPerGuest: 20,
    capacityPurchasePolicy: 'owner_and_selected',
    accessCode,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  inMemoryStore.events.set(demoId, event);
  inMemoryStore.events.set('demo-kafue-sunset-001', event);
  inMemoryStore.accessCodes.set(accessCode.toUpperCase(), demoId);
  inMemoryStore.accessCodes.set('DEMO-KAFUE-SUNSET-001', demoId);
  inMemoryStore.accessCodes.set('KAFUE', demoId);
  inMemoryStore.accessCodes.set('2026', demoId);
  inMemoryStore.accessCodes.set('SONKHA', demoId);

  // Add default owner membership and manager
  inMemoryStore.managers.set('mgr-001', {
    id: 'mgr-001',
    eventId: demoId,
    email: 'smwizye@gmail.com',
    name: 'Event Coordinator',
    permissions: {
      canViewDashboard: true,
      canViewAlbum: true,
      canAddPhotos: true,
      canRemovePhotos: true,
      canDownloadPhotos: true,
      canDownloadFullAlbum: true,
      canManageEventStatus: true,
      canReopenEvent: true,
      canPurchaseCapacity: true,
      canManageManagers: true,
      canChangeAccessSettings: true,
      canExtendAlbum: true,
      canDeleteEvent: false,
    },
  });

  // Log creation
  inMemoryStore.activityLogs.push({
    id: crypto.randomUUID(),
    eventId: demoId,
    actorId: 'usr-owner-001',
    actorRole: 'owner',
    actorName: 'Event Owner',
    action: 'event_created',
    metadata: { code: accessCode, capacity: 5000 },
    createdAt: now.toISOString(),
  });

  return event;
}

seedDefaultEventIfNeeded();

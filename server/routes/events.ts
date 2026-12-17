import { Router, type Request, type Response } from 'express';
import crypto from 'crypto';
import { inMemoryStore } from '../db.ts';
import type { SonkhaEvent, ManagerPermissions } from '../types.ts';

export const eventsRouter = Router();

// Rate limiter helper for code lookup
const codeLookupAttempts = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = codeLookupAttempts.get(ip);
  if (!entry || entry.resetAt < now) {
    codeLookupAttempts.set(ip, { count: 1, resetAt: now + 60000 });
    return true;
  }
  if (entry.count >= 20) {
    return false; // Max 20 requests per minute
  }
  entry.count++;
  return true;
}

// Generate friendly, unguessable event code (e.g., "KAFUE-4821")
function generateEventCode(prefix = 'SNK'): string {
  const randomNum = Math.floor(1000 + Math.random() * 9000);
  return `${prefix.toUpperCase()}-${randomNum}`;
}

// Helper to compute album time remaining
export function calculateTimeRemaining(event: SonkhaEvent): {
  isExpired: boolean;
  daysRemaining: number;
  label: string;
} {
  if (!event.expiresAt) {
    return { isExpired: false, daysRemaining: event.albumDurationDays, label: `${event.albumDurationDays} days remaining` };
  }
  const now = new Date().getTime();
  const expiry = new Date(event.expiresAt).getTime();
  const diffMs = expiry - now;

  if (diffMs <= 0) {
    return { isExpired: true, daysRemaining: 0, label: 'Album Expired' };
  }

  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  return { isExpired: false, daysRemaining: days, label: `${days} days remaining` };
}

// GET all public events / user events
eventsRouter.get('/', (req: Request, res: Response) => {
  const events = Array.from(inMemoryStore.events.values()).map(event => {
    const timeInfo = calculateTimeRemaining(event);
    const contributions = Array.from(inMemoryStore.contributions.values())
      .filter(c => c.eventId === event.id && c.state === 'accepted');

    return {
      ...event,
      acceptedCount: contributions.length,
      daysRemaining: timeInfo.daysRemaining,
      timeRemainingLabel: timeInfo.label,
      isExpired: timeInfo.isExpired,
    };
  });

  res.json({ events });
});

// GET event by human-readable access code (e.g. /by-code/SONKHA-2026)
eventsRouter.get('/by-code/:code', (req: Request, res: Response) => {
  const clientIp = req.ip || 'anonymous';
  if (!checkRateLimit(clientIp)) {
    return res.status(429).json({ error: 'Too many lookup requests. Please wait a minute.' });
  }

  const code = req.params.code.trim().toUpperCase();
  let eventId = inMemoryStore.accessCodes.get(code);

  if (!eventId) {
    // Check without hyphens or lowercase/uppercase
    const cleanCode = code.replace(/[^A-Z0-9]/g, '');
    for (const [regCode, id] of inMemoryStore.accessCodes.entries()) {
      if (regCode.replace(/[^A-Z0-9]/g, '') === cleanCode) {
        eventId = id;
        break;
      }
    }
  }

  if (!eventId) {
    // Match event ID directly or name substring
    for (const [id, ev] of inMemoryStore.events.entries()) {
      if (id === code || ev.name.toUpperCase().includes(code)) {
        eventId = id;
        break;
      }
    }
  }

  if (!eventId) {
    return res.status(404).json({ error: 'Event PIN or code not found. Please verify with your event host.' });
  }

  const event = inMemoryStore.events.get(eventId);
  if (!event) {
    return res.status(404).json({ error: 'Event not found.' });
  }

  const timeInfo = calculateTimeRemaining(event);
  const acceptedCount = Array.from(inMemoryStore.contributions.values())
    .filter(c => c.eventId === event.id && c.state === 'accepted').length;

  res.json({
    event: {
      ...event,
      acceptedCount,
      daysRemaining: timeInfo.daysRemaining,
      timeRemainingLabel: timeInfo.label,
      isExpired: timeInfo.isExpired,
    },
  });
});

// GET single event by ID
eventsRouter.get('/:id', (req: Request, res: Response) => {
  const event = inMemoryStore.events.get(req.params.id);
  if (!event) {
    return res.status(404).json({ error: 'Event not found.' });
  }

  const timeInfo = calculateTimeRemaining(event);
  const acceptedCount = Array.from(inMemoryStore.contributions.values())
    .filter(c => c.eventId === event.id && c.state === 'accepted').length;
  const pendingCount = Array.from(inMemoryStore.contributions.values())
    .filter(c => c.eventId === event.id && c.state === 'pending_upload').length;

  res.json({
    event: {
      ...event,
      acceptedCount,
      pendingCount,
      daysRemaining: timeInfo.daysRemaining,
      timeRemainingLabel: timeInfo.label,
      isExpired: timeInfo.isExpired,
    },
  });
});

// POST create event
eventsRouter.post('/', (req: Request, res: Response) => {
  const {
    name,
    description,
    eventDate,
    endDate,
    timeZone = 'Africa/Lusaka',
    visibility = 'public',
    albumDurationDays = 90,
    openingMode = 'open_now', // Default to open_now so guests can upload right away
    hardCapacity = 5000,
    overflowBuffer = 500,
    maxContributionsPerGuest = 20,
    capacityPurchasePolicy = 'owner_and_selected',
    coverImageUrl,
    accessCode: customAccessCode,
    eventType,
    id: requestedId,
  } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Event name is required.' });
  }

  const id = requestedId || crypto.randomUUID();
  const prefix = name.replace(/[^a-zA-Z]/g, '').slice(0, 4).toUpperCase() || 'SNK';
  const cleanCustomCode = customAccessCode ? String(customAccessCode).trim().toUpperCase() : '';
  const accessCode = cleanCustomCode.length >= 3 ? cleanCustomCode : generateEventCode(prefix);

  const now = new Date();
  const openedAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + (Number(albumDurationDays) || 90) * 24 * 60 * 60 * 1000).toISOString();

  const event: SonkhaEvent = {
    id,
    ownerId: 'usr-owner-001',
    name: name.trim(),
    description: description?.trim() || (eventType ? `${eventType} event album on Sonkha` : ''),
    coverImageUrl: coverImageUrl || 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1200&q=80',
    eventDate: eventDate || now.toISOString(),
    endDate,
    timeZone,
    visibility: visibility === 'private' ? 'private' : 'public',
    status: 'live',
    albumStatus: 'active',
    albumDurationDays: Number(albumDurationDays) || 90,
    openedAt,
    expiresAt,
    gracePeriodDays: 30,
    hardCapacity: Number(hardCapacity) || 5000,
    overflowBuffer: Number(overflowBuffer) || 500,
    maxContributionsPerGuest: Number(maxContributionsPerGuest) || 20,
    capacityPurchasePolicy,
    accessCode,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  inMemoryStore.events.set(id, event);
  inMemoryStore.accessCodes.set(accessCode, id);
  const unhyphenated = accessCode.replace(/[^A-Z0-9]/g, '');
  if (unhyphenated) {
    inMemoryStore.accessCodes.set(unhyphenated, id);
  }

  // Record audit log
  inMemoryStore.activityLogs.push({
    id: crypto.randomUUID(),
    eventId: id,
    actorId: 'usr-owner-001',
    actorRole: 'owner',
    actorName: 'Event Owner',
    action: 'event_created',
    metadata: { name: event.name, accessCode, status: event.status },
    createdAt: now.toISOString(),
  });

  res.status(201).json({ event });
});

// PATCH update event settings
eventsRouter.patch('/:id', (req: Request, res: Response) => {
  const event = inMemoryStore.events.get(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found.' });

  const {
    name,
    description,
    coverImageUrl,
    visibility,
    maxContributionsPerGuest,
    capacityPurchasePolicy,
  } = req.body;

  if (name !== undefined) event.name = name.trim();
  if (description !== undefined) event.description = description.trim();
  if (coverImageUrl !== undefined) event.coverImageUrl = coverImageUrl;
  if (visibility !== undefined) event.visibility = visibility;
  if (maxContributionsPerGuest !== undefined) event.maxContributionsPerGuest = Math.max(1, Number(maxContributionsPerGuest));
  if (capacityPurchasePolicy !== undefined) event.capacityPurchasePolicy = capacityPurchasePolicy;

  event.updatedAt = new Date().toISOString();

  res.json({ event });
});

// POST transition event status: 'draft' -> 'live' -> 'completed' -> 'reopen'
eventsRouter.post('/:id/status', (req: Request, res: Response) => {
  const event = inMemoryStore.events.get(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found.' });

  const { targetStatus } = req.body; // 'live', 'completed', 'reopen'
  const now = new Date();

  if (targetStatus === 'live') {
    event.status = 'live';
    if (!event.openedAt) {
      event.openedAt = now.toISOString();
      event.expiresAt = new Date(now.getTime() + event.albumDurationDays * 24 * 60 * 60 * 1000).toISOString();
    }
  } else if (targetStatus === 'completed') {
    // Completing closes new contributions but DOES NOT expire the album
    event.status = 'completed';
    event.completedAt = now.toISOString();
  } else if (targetStatus === 'reopen') {
    // Reopening preserves accepted photos, settings, payment records, and original expiry date
    if (event.albumStatus === 'expired') {
      return res.status(400).json({ error: 'Cannot reopen an expired album. Extend the album duration first.' });
    }
    event.status = 'live';
    event.completedAt = undefined;
  } else {
    return res.status(400).json({ error: 'Invalid target status. Use live, completed, or reopen.' });
  }

  event.updatedAt = now.toISOString();

  // Audit log
  inMemoryStore.activityLogs.push({
    id: crypto.randomUUID(),
    eventId: event.id,
    actorId: 'usr-owner-001',
    actorRole: 'owner',
    actorName: 'Event Owner',
    action: targetStatus === 'reopen' ? 'event_reopened' : `event_${targetStatus}`,
    metadata: { status: event.status, expiresAt: event.expiresAt },
    createdAt: now.toISOString(),
  });

  res.json({ event });
});

// POST extend album duration
eventsRouter.post('/:id/extend', (req: Request, res: Response) => {
  const event = inMemoryStore.events.get(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found.' });

  const { days = 30 } = req.body;
  const daysToAdd = Math.max(1, Number(days));

  const baseDate = event.expiresAt ? new Date(event.expiresAt) : new Date();
  const newExpiry = new Date(baseDate.getTime() + daysToAdd * 24 * 60 * 60 * 1000);

  event.expiresAt = newExpiry.toISOString();
  event.albumStatus = 'active'; // Restores from expired if in grace period
  event.updatedAt = new Date().toISOString();

  inMemoryStore.activityLogs.push({
    id: crypto.randomUUID(),
    eventId: event.id,
    actorId: 'usr-owner-001',
    actorRole: 'owner',
    actorName: 'Event Owner',
    action: 'album_extended',
    metadata: { daysAdded: daysToAdd, newExpiresAt: event.expiresAt },
    createdAt: new Date().toISOString(),
  });

  res.json({
    event,
    message: `Album successfully extended by ${daysToAdd} days.`,
  });
});

// GET / POST managers
eventsRouter.get('/:id/managers', (req: Request, res: Response) => {
  const managers = Array.from(inMemoryStore.managers.values())
    .filter(m => m.eventId === req.params.id);
  res.json({ managers });
});

eventsRouter.post('/:id/managers', (req: Request, res: Response) => {
  const { email, name, permissions } = req.body;
  if (!email || !name) {
    return res.status(400).json({ error: 'Manager email and name are required.' });
  }

  const defaultPermissions: ManagerPermissions = {
    canViewDashboard: true,
    canViewAlbum: true,
    canAddPhotos: true,
    canRemovePhotos: Boolean(permissions?.canRemovePhotos),
    canDownloadPhotos: true,
    canDownloadFullAlbum: Boolean(permissions?.canDownloadFullAlbum),
    canManageEventStatus: Boolean(permissions?.canManageEventStatus),
    canReopenEvent: Boolean(permissions?.canReopenEvent),
    canPurchaseCapacity: Boolean(permissions?.canPurchaseCapacity),
    canManageManagers: Boolean(permissions?.canManageManagers),
    canChangeAccessSettings: Boolean(permissions?.canChangeAccessSettings),
    canExtendAlbum: Boolean(permissions?.canExtendAlbum),
    canDeleteEvent: false,
  };

  const id = crypto.randomUUID();
  const managerRecord = {
    id,
    eventId: req.params.id,
    email,
    name,
    permissions: defaultPermissions,
  };

  inMemoryStore.managers.set(id, managerRecord);

  res.status(201).json({ manager: managerRecord });
});

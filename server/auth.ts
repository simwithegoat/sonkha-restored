import crypto from 'crypto';
import { inMemoryStore } from './db.ts';
import type { GuestSession } from './types.ts';

const SECRET_SALT = process.env.SESSION_SIGNING_SECRET || 'sonkha-secure-salt-2026';

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token + SECRET_SALT).digest('hex');
}

export function hashPhone(phone: string): string {
  // Normalize phone number (strip whitespace, dashes, plus)
  const normalized = phone.replace(/[^0-9]/g, '');
  return crypto.createHash('sha256').update(normalized + SECRET_SALT).digest('hex');
}

export function createGuestSession(eventId: string, displayName?: string): { token: string; session: GuestSession } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = new Date().toISOString();

  const session: GuestSession = {
    id: crypto.randomUUID(),
    eventId,
    tokenHash,
    displayName: displayName?.trim() || 'Guest',
    isVerified: false,
    createdAt: now,
    lastActiveAt: now,
  };

  inMemoryStore.guestSessions.set(session.id, session);
  return { token, session };
}

export function validateGuestSession(token: string, requiredEventId?: string): GuestSession | null {
  if (!token) return null;
  const tokenHash = hashToken(token);
  
  for (const session of inMemoryStore.guestSessions.values()) {
    if (session.tokenHash === tokenHash) {
      // Check event binding
      if (requiredEventId && session.eventId !== requiredEventId) {
        return null; // Prevents cross-event usage
      }
      session.lastActiveAt = new Date().toISOString();
      return session;
    }
  }
  return null;
}

export function generateOTP(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

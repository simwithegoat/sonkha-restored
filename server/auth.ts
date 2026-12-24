import crypto from 'crypto';
import { inMemoryStore } from './db.ts';
import type { GuestSession } from './types.ts';

const rawSecret = process.env.SESSION_SIGNING_SECRET?.trim();
if (!rawSecret && process.env.NODE_ENV === 'production') {
  throw new Error('SESSION_SIGNING_SECRET is required in production.');
}
const SECRET_SALT = rawSecret || 'sonkha-secure-salt-2026';

// Phase A.3 (Finding 3): O(1) session validation. The previous linear scan
// over all sessions made every validation more expensive as the session map
// grew (O(n) per call, quadratic under load — a session-map exhaustion
// amplifier). This tokenHash -> sessionId index makes steady-state lookup
// constant-time; it self-heals if code mutates `guestSessions` directly
// (tests do), rebuilding from the store on a miss or stale entry.
const tokenHashIndex = new Map<string, string>(); // tokenHash -> session.id

function findSessionByTokenHash(tokenHash: string): GuestSession | null {
  const sessionId = tokenHashIndex.get(tokenHash);
  if (sessionId !== undefined) {
    const session = inMemoryStore.guestSessions.get(sessionId);
    if (session && session.tokenHash === tokenHash) {
      return session;
    }
  }
  // Miss or stale entry (store mutated externally): rebuild once, retry.
  tokenHashIndex.clear();
  for (const [id, s] of inMemoryStore.guestSessions) {
    tokenHashIndex.set(s.tokenHash, id);
  }
  const retryId = tokenHashIndex.get(tokenHash);
  return retryId !== undefined ? (inMemoryStore.guestSessions.get(retryId) ?? null) : null;
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token + SECRET_SALT).digest('hex');
}

/**
 * Phase A.3 follow-up (RT-1): OTPs are stored and compared as salted digests
 * only — never plaintext. Domain-separated from token hashes so a token hash
 * can never be confused with an OTP hash.
 */
export function hashOtp(otp: string): string {
  return hashToken(`otp:${otp}`);
}

/**
 * Constant-time digest comparison. Inputs are hex digests of equal length in
 * normal operation; unequal lengths fail closed without leaking timing about
 * the digest contents.
 */
export function safeHashEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || a.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

export function hashPhone(phone: string): string {
  // Normalize phone number (strip whitespace, dashes, plus)
  const normalized = phone.replace(/[^0-9]/g, '');
  return crypto.createHash('sha256').update(normalized + SECRET_SALT).digest('hex');
}

export function createGuestSession(
  eventId: string,
  displayName?: string,
  opts?: { phoneNumberHash?: string; isVerified?: boolean },
): { token: string; session: GuestSession } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = new Date().toISOString();

  const session: GuestSession = {
    id: crypto.randomUUID(),
    eventId,
    tokenHash,
    displayName: displayName?.trim() || 'Guest',
    isVerified: opts?.isVerified === true,
    createdAt: now,
    lastActiveAt: now,
  };
  if (opts?.phoneNumberHash) {
    session.phoneNumberHash = opts.phoneNumberHash;
  }

  inMemoryStore.guestSessions.set(session.id, session);
  tokenHashIndex.set(tokenHash, session.id);
  return { token, session };
}

export function validateGuestSession(token: string, requiredEventId?: string): GuestSession | null {
  if (!token) return null;
  const tokenHash = hashToken(token);

  const session = findSessionByTokenHash(tokenHash);
  if (!session) return null;

  // Event binding (requiredEventId enforced by callers that resolve the
  // canonical event first — see Phase A/A.1 call sites)
  if (requiredEventId && session.eventId !== requiredEventId) {
    return null; // Prevents cross-event usage
  }
  session.lastActiveAt = new Date().toISOString();
  return session;
}

export function generateOTP(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

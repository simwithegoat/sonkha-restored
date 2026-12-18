import { Router, type Request, type Response } from 'express';
import { inMemoryStore } from '../db.ts';
import { createGuestSession, validateGuestSession, hashPhone, generateOTP } from '../auth.ts';

export const guestsRouter = Router();

// Rate limiter for OTP
const otpRateLimits = new Map<string, { attempts: number; windowReset: number }>();

// Phase A.3 (Finding 3): guest-session creation abuse control. Window-based
// per-IP limit on POST /join — unrestricted joins allow session-map
// exhaustion (each join mints a durable GuestSession). Legitimate guests join
// once per event; the limit is generous for real use (retries, a few events)
// but stops scripted flooding. Product rules unchanged: joining stays open
// for EXISTING events with no registration, email or phone requirement, and
// session lifetime semantics (90-day max design + future idle expiry) are
// untouched.
const JOIN_RATE_LIMIT = 10; // joins per window per IP
const JOIN_RATE_WINDOW_MS = 60_000;
const joinRateLimits = new Map<string, { count: number; windowReset: number }>();

function isJoinRateLimited(ip: string, now = Date.now()): boolean {
  const entry = joinRateLimits.get(ip);
  if (!entry || entry.windowReset <= now) {
    joinRateLimits.set(ip, { count: 1, windowReset: now + JOIN_RATE_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > JOIN_RATE_LIMIT;
}

/** Test seam (not HTTP-reachable): deterministic rate-limit state per test. */
export function __resetJoinRateLimiterForTests(): void {
  joinRateLimits.clear();
}

// POST /api/guest/join
// Joins an event without creating a permanent user account
guestsRouter.post('/join', (req: Request, res: Response) => {
  const { eventId, displayName } = req.body;

  // Phase A.3 (Finding 3): rate limit BEFORE any session side effect.
  if (isJoinRateLimited(req.ip || 'unknown')) {
    return res.status(429).json({ error: 'Too many session requests. Please wait a moment and try again.', code: 'RATE_LIMITED' });
  }

  if (!eventId || typeof eventId !== 'string') {
    return res.status(400).json({ error: 'Event ID is required.' });
  }

  // Phase A.2: displayName is untrusted — validate type and length before it
  // is persisted as the session display name (later surfaced as contributor
  // attribution and inside the SVG placeholder). Empty/omitted names keep
  // defaulting to 'Guest' as before.
  if (displayName !== undefined && displayName !== null &&
      (typeof displayName !== 'string' || displayName.length > 100)) {
    return res.status(400).json({ error: 'displayName must be a string of at most 100 characters.' });
  }

  const event = inMemoryStore.events.get(eventId);
  if (!event) {
    return res.status(404).json({ error: 'Event not found.' });
  }

  // Create cryptographically unguessable guest session bound to this event
  const { token, session } = createGuestSession(eventId, displayName);

  // Set secure HTTP-only cookie if in supported browser context
  res.cookie('sonkha_guest_token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 90 * 24 * 60 * 60 * 1000,
  });

  res.status(201).json({
    token,
    session: {
      id: session.id,
      eventId: session.eventId,
      displayName: session.displayName,
      isVerified: session.isVerified,
      createdAt: session.createdAt,
    },
    event: {
      id: event.id,
      name: event.name,
      status: event.status,
      maxContributionsPerGuest: event.maxContributionsPerGuest,
    },
  });
});

// GET /api/guest/me
// Re-validates existing guest session token
guestsRouter.get('/me', (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ')
    ? authHeader.slice(7)
    : (req.cookies?.sonkha_guest_token as string);

  const eventId = req.query.eventId as string;

  if (!token) {
    return res.status(401).json({ error: 'No guest session token provided.' });
  }

  const session = validateGuestSession(token, eventId);
  if (!session) {
    return res.status(401).json({ error: 'Invalid or expired session token.' });
  }

  // Get current active contributions count for this session
  const contributions = Array.from(inMemoryStore.contributions.values())
    .filter(c => c.guestSessionId === session.id && (c.state === 'accepted' || c.state === 'pending_upload'));

  res.json({
    session: {
      id: session.id,
      eventId: session.eventId,
      displayName: session.displayName,
      isVerified: session.isVerified,
      createdAt: session.createdAt,
    },
    activeContributionsCount: contributions.length,
  });
});

// POST /api/guest/request-otp
// Optional phone verification request
guestsRouter.post('/request-otp', (req: Request, res: Response) => {
  const { token, eventId, phoneNumber } = req.body;

  if (!phoneNumber || phoneNumber.trim().length < 6) {
    return res.status(400).json({ error: 'Please enter a valid phone number.' });
  }

  const session = validateGuestSession(token, eventId);
  if (!session) {
    return res.status(401).json({ error: 'Valid guest session required.' });
  }

  const phoneHash = hashPhone(phoneNumber);
  const otp = generateOTP();
  const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

  inMemoryStore.guestRecoveries.set(phoneHash, {
    eventId,
    phoneHash,
    otpHash: otp, // In dev/test we keep this for instant verification
    expiresAt,
  });

  console.log(`[Sonkha Auth] Simulated OTP sent for verified recovery of ${phoneNumber}: ${otp}`);

  res.json({
    message: 'Verification code sent.',
    phoneMasked: phoneNumber.slice(-4).padStart(phoneNumber.length, '*'),
    debugOtp: process.env.NODE_ENV !== 'production' ? otp : undefined,
  });
});

// POST /api/guest/verify-otp
// Confirms phone verification for recovery
guestsRouter.post('/verify-otp', (req: Request, res: Response) => {
  const { token, eventId, phoneNumber, otp } = req.body;

  const session = validateGuestSession(token, eventId);
  if (!session) {
    return res.status(401).json({ error: 'Valid guest session required.' });
  }

  const phoneHash = hashPhone(phoneNumber);
  const recovery = inMemoryStore.guestRecoveries.get(phoneHash);

  if (!recovery || recovery.expiresAt < Date.now() || recovery.otpHash !== otp?.trim()) {
    return res.status(400).json({ error: 'Invalid or expired verification code.' });
  }

  session.isVerified = true;
  session.phoneNumberHash = phoneHash;

  res.json({
    success: true,
    message: 'Phone verified. Your contributions can now be recovered on new devices.',
    isVerified: true,
  });
});

// POST /api/guest/recover
// Recovers verified participation on a new device
guestsRouter.post('/recover', (req: Request, res: Response) => {
  const { eventId, phoneNumber, otp } = req.body;

  if (!phoneNumber || !otp) {
    return res.status(400).json({ error: 'Phone number and OTP are required for recovery.' });
  }

  const phoneHash = hashPhone(phoneNumber);
  const recovery = inMemoryStore.guestRecoveries.get(phoneHash);

  if (!recovery || recovery.expiresAt < Date.now() || recovery.otpHash !== otp.trim()) {
    return res.status(400).json({ error: 'Invalid or expired verification code.' });
  }

  // Find previous verified session for this event and phone hash
  let matchedSession: any = null;
  for (const sess of inMemoryStore.guestSessions.values()) {
    if (sess.eventId === eventId && sess.phoneNumberHash === phoneHash) {
      matchedSession = sess;
      break;
    }
  }

  if (!matchedSession) {
    return res.status(404).json({
      error: 'No prior contributions found associated with this phone number for this event.',
    });
  }

  // Generate fresh session token pointing to the existing session ID
  const { token } = createGuestSession(eventId, matchedSession.displayName);

  res.json({
    success: true,
    message: 'Participation restored successfully.',
    token,
    // Phase A.1 (F3): never expose internal credential material (tokenHash,
    // phoneNumberHash). Return only the safe public session shape used by
    // /join and /me.
    session: {
      id: matchedSession.id,
      eventId: matchedSession.eventId,
      displayName: matchedSession.displayName,
      isVerified: matchedSession.isVerified,
      createdAt: matchedSession.createdAt,
    },
  });
});

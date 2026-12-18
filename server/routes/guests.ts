import { Router, type Request, type Response } from 'express';
import crypto from 'crypto';
import { inMemoryStore } from '../db.ts';
import { createGuestSession, validateGuestSession, hashPhone, hashOtp, safeHashEqual } from '../auth.ts';
import { getGuestActiveCount } from './contributions.ts'; // TA-3: identical active-contribution semantics

export const guestsRouter = Router();

// ── Phase A.3 follow-up (RT-3): bounded, self-evicting windowed rate limiter.
// Entries expire with their window and are swept opportunistically; the key
// space is hard-capped so attacker-chosen keys (IPs, phone hashes) can never
// grow the map without bound.
export class WindowedRateLimiter {
  private entries = new Map<string, { count: number; resetAt: number }>();
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly maxKeys = 5000,
  ) {}

  /** Returns true when the call EXCEEDS the limit (caller should refuse). */
  hit(key: string, now = Date.now()): boolean {
    this.sweep(now);
    const entry = this.entries.get(key);
    if (!entry || entry.resetAt <= now) {
      this.entries.set(key, { count: 1, resetAt: now + this.windowMs });
      this.enforceBound(); // a fresh key must never leave the map oversized
      return this.limit < 1;
    }
    entry.count += 1;
    return entry.count > this.limit;
  }

  /** Expired-entry eviction + hard key-space bound (oldest windows evicted). */
  sweep(now = Date.now()): void {
    for (const [key, entry] of this.entries) {
      if (entry.resetAt <= now) this.entries.delete(key);
    }
    this.enforceBound();
  }

  private enforceBound(): void {
    while (this.entries.size > this.maxKeys) {
      let oldestKey: string | null = null;
      let oldestReset = Infinity;
      for (const [key, entry] of this.entries) {
        if (entry.resetAt < oldestReset) {
          oldestReset = entry.resetAt;
          oldestKey = key;
        }
      }
      if (oldestKey === null) break;
      this.entries.delete(oldestKey);
    }
  }

  reset(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

/**
 * Phase A.3 follow-up (RT-3): trustworthy client-IP resolution.
 *
 * Default (SONKHA_TRUSTED_PROXY_HOPS unset or '0'): the TCP peer address is
 * used and X-Forwarded-For is NEVER consulted — spoofed headers cannot bypass
 * limits when clients can reach the service directly.
 *
 * N >= 1: the deployment MUST guarantee that all client traffic traverses
 * exactly N trusted reverse-proxy hops and that the nearest trusted proxy
 * REPLACES (not appends to) X-Forwarded-For. Only then is the Nth-from-right
 * forwarded entry accepted as the client address. If the header is absent,
 * malformed, or shorter than the configured hop count, resolution falls back
 * to the TCP peer (the more restrictive choice for rate limiting).
 */
export function resolveClientIp(
  socketAddress?: string,
  forwardedFor?: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const socket = normalizeIp(socketAddress || '') || 'unknown';
  const hops = Number.parseInt(env.SONKHA_TRUSTED_PROXY_HOPS || '0', 10);
  if (!Number.isFinite(hops) || hops <= 0) return socket;

  const raw = String(forwardedFor || '').slice(0, 2048);
  const parts = raw
    .split(',')
    .map((part) => normalizeIp(part))
    .filter((part): part is string => part !== null);
  if (parts.length < hops) return socket; // fewer hops than configured: conservative fallback
  const candidate = parts[parts.length - hops];
  return candidate || socket;
}

function normalizeIp(raw: string): string | null {
  let ip = raw.trim().replace(/^"|"$/g, '').toLowerCase();
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  // Strip an :port suffix from IPv4 literals ("1.2.3.4:5678") — never from IPv6
  const v4Port = ip.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d{1,5}$/);
  if (v4Port) ip = v4Port[1];
  if (!/^[0-9a-f:.]+$/.test(ip) || ip.length === 0) return null;
  return ip;
}

function clientIpOf(req: Request): string {
  const xf = req.headers['x-forwarded-for'];
  return resolveClientIp(
    req.socket?.remoteAddress,
    Array.isArray(xf) ? xf.join(',') : typeof xf === 'string' ? xf : undefined,
  );
}

// ── Session/OTP abuse controls (Phase A.3 follow-up, RT-1). All limits are
// enforced BEFORE any session-creation side effect. Keys combine client IP and
// normalized phone hash so rotating request parameters cannot evade them.
const OTP_WINDOW_MS = 10 * 60_000; // OTP lifetime and attempt windows
const joinLimiter = new WindowedRateLimiter(10, 60_000); // joins / 60s / client IP (unchanged product behavior)
const joinGlobalLimiter = new WindowedRateLimiter(60, 60_000); // global backstop
const otpRequestByIp = new WindowedRateLimiter(5, OTP_WINDOW_MS); // request-otp / 10min / client IP
const otpRequestByPhone = new WindowedRateLimiter(3, OTP_WINDOW_MS); // request-otp / 10min / phone
const otpAttemptByIp = new WindowedRateLimiter(10, OTP_WINDOW_MS); // verify+recover attempts / 10min / client IP
const recoverByIp = new WindowedRateLimiter(5, OTP_WINDOW_MS); // recover / 10min / client IP
const recoverMintByPhone = new WindowedRateLimiter(3, 60 * 60_000); // successful recoveries / hour / phone
const recoverMintGlobal = new WindowedRateLimiter(30, 60 * 60_000); // global session-mint backstop

const OTP_MAX_FAILED_ATTEMPTS = 5; // per issued code — brute-force lockout
const OTP_MAX_USES = 4; // successful verify+recover calls per issued code

/**
 * Test seam (not HTTP-reachable): deterministic rate-limit state per test.
 * Existing suites call this in beforeEach; it now clears every limiter bucket.
 */
export function __resetJoinRateLimiterForTests(): void {
  joinLimiter.reset();
  joinGlobalLimiter.reset();
  otpRequestByIp.reset();
  otpRequestByPhone.reset();
  otpAttemptByIp.reset();
  recoverByIp.reset();
  recoverMintByPhone.reset();
  recoverMintGlobal.reset();
}

// POST /api/guest/join
// Joins an event without creating a permanent user account
guestsRouter.post('/join', (req: Request, res: Response) => {
  const { eventId, displayName } = req.body;

  // Phase A.3 (Finding 3) + follow-up (RT-3): rate limit BEFORE any session
  // side effect, keyed by a trustworthy client IP (forwarded headers are only
  // honored under an explicitly configured proxy topology — see
  // resolveClientIp), with a global backstop.
  const clientIp = clientIpOf(req);
  if (joinLimiter.hit(clientIp) || joinGlobalLimiter.hit('global')) {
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
// Optional phone verification request (phone verification stays OPTIONAL —
// ordinary QR/PIN guests never need a phone). RT-1: OTPs are generated with
// cryptographically secure randomness, stored only as salted digests, and are
// never returned or logged outside an explicit test-only configuration.
guestsRouter.post('/request-otp', (req: Request, res: Response) => {
  const { token, eventId, phoneNumber } = req.body;
  const clientIp = clientIpOf(req);

  if (otpRequestByIp.hit(clientIp)) {
    return res.status(429).json({ error: 'Too many verification code requests. Please wait and try again.', code: 'RATE_LIMITED' });
  }

  if (!phoneNumber || typeof phoneNumber !== 'string' || phoneNumber.trim().length < 6) {
    return res.status(400).json({ error: 'Please enter a valid phone number.' });
  }

  const session = validateGuestSession(token, eventId);
  if (!session) {
    return res.status(401).json({ error: 'Valid guest session required.' });
  }

  const phoneHash = hashPhone(phoneNumber);
  if (otpRequestByPhone.hit(phoneHash)) {
    return res.status(429).json({ error: 'Too many verification code requests for this phone number. Please wait and try again.', code: 'RATE_LIMITED' });
  }

  // crypto.randomInt is CSPRNG-backed (the previous Math.random OTP was
  // predictable). Only the salted digest is persisted.
  const otp = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const expiresAt = Date.now() + OTP_WINDOW_MS;

  inMemoryStore.guestRecoveries.set(phoneHash, {
    eventId,
    phoneHash,
    otpHash: hashOtp(otp),
    expiresAt,
    attempts: 0,
    uses: 0,
    requestedSessionId: session.id,
  });

  res.json({
    message: 'Verification code sent.',
    phoneMasked: phoneNumber.slice(-4).padStart(phoneNumber.length, '*'),
    // Test-only exposure: requires the explicit SONKHA_EXPOSE_OTP_FOR_TESTS
    // configuration. Ordinary development and production never receive the
    // code in a response or log line.
    ...(process.env.SONKHA_EXPOSE_OTP_FOR_TESTS === '1' ? { debugOtp: otp } : {}),
  });
});

// Shared RT-1 OTP verification logic for verify-otp and recover: hashed,
// constant-time comparison, failed-attempt lockout, and a per-code use cap so
// one issued code can never mint unbounded sessions.
//
// Task 13 (TA-4): every consumption is BOUND to the event the code was issued
// for, and (for verify-otp) to the requesting guest session. Binding failures
// return the exact same non-oracle response as invalid/expired codes and count
// toward the same failed-attempt lockout (five failed attempts — guesses or
// mis-bound presentations — destroy the code).
const OTP_INVALID_RESPONSE = { status: 400 as const, error: 'Invalid or expired verification code.' };

function consumeOtp(
  phoneHash: string,
  presentedOtp: unknown,
  binding: { eventId: string; sessionId?: string },
): { ok: true } | { ok: false; status: number; error: string; code?: string } {
  const recovery = inMemoryStore.guestRecoveries.get(phoneHash);
  if (!recovery || recovery.expiresAt < Date.now()) {
    if (recovery) inMemoryStore.guestRecoveries.delete(phoneHash);
    return { ok: false, ...OTP_INVALID_RESPONSE };
  }
  // TA-4: event binding (verify-otp AND recover) and requesting-session
  // binding (verify-otp only — recover is new-device by design).
  const bindingOk =
    recovery.eventId === binding.eventId &&
    (binding.sessionId === undefined || recovery.requestedSessionId === binding.sessionId);
  const validShape = typeof presentedOtp === 'string' && /^\d{6}$/.test(presentedOtp.trim());
  const matches = bindingOk && validShape && safeHashEqual(hashOtp((presentedOtp as string).trim()), recovery.otpHash);
  if (!matches) {
    recovery.attempts += 1;
    if (recovery.attempts >= OTP_MAX_FAILED_ATTEMPTS) {
      inMemoryStore.guestRecoveries.delete(phoneHash); // brute-force lockout
    }
    return { ok: false, ...OTP_INVALID_RESPONSE };
  }
  if (recovery.uses >= OTP_MAX_USES) {
    return { ok: false, status: 429, error: 'This verification code has been used too many times. Request a new one.', code: 'OTP_USE_LIMIT_REACHED' };
  }
  recovery.uses += 1;
  return { ok: true };
}

// POST /api/guest/verify-otp
// Confirms phone verification for recovery
guestsRouter.post('/verify-otp', (req: Request, res: Response) => {
  const { token, eventId, phoneNumber, otp } = req.body;

  if (otpAttemptByIp.hit(clientIpOf(req))) {
    return res.status(429).json({ error: 'Too many verification attempts. Please wait and try again.', code: 'RATE_LIMITED' });
  }

  const session = validateGuestSession(token, eventId);
  if (!session) {
    return res.status(401).json({ error: 'Valid guest session required.' });
  }

  // Task 13 (TA-3): immutable-while-active verified identity. A session may
  // only CHANGE its verified phone identity while it holds zero active
  // contributions (pending_upload + accepted, existing quota semantics —
  // rejected/deleted never count). Same-phone re-verification is idempotent.
  // Checked BEFORE OTP consumption so no code use is burned, and independent
  // of the OTP so the response cannot act as an OTP oracle.
  const phoneHash = hashPhone(phoneNumber);
  if (session.phoneNumberHash && session.phoneNumberHash !== phoneHash) {
    const activeHere = getGuestActiveCount(session.id, session.eventId);
    if (activeHere > 0) {
      return res.status(409).json({
        error: 'This session has active contributions and cannot change its verified phone identity.',
        code: 'IDENTITY_BINDING_LOCKED',
      });
    }
  }

  const result = consumeOtp(phoneHash, otp, { eventId, sessionId: session.id });
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error, ...(result.code ? { code: result.code } : {}) });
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

  const clientIp = clientIpOf(req);
  if (recoverByIp.hit(clientIp)) {
    return res.status(429).json({ error: 'Too many recovery attempts. Please wait and try again.', code: 'RATE_LIMITED' });
  }

  const phoneHash = hashPhone(phoneNumber);
  // Task 13 (TA-4): recover validates the EVENT the code was issued for, but
  // not the requesting session — recovery supports new-device continuity.
  const result = consumeOtp(phoneHash, otp, { eventId });
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error, ...(result.code ? { code: result.code } : {}) });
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

  // RT-1: session-mint limits are enforced BEFORE creation. Per-phone and
  // global caps mean repeated recovery can never mint unbounded sessions even
  // with fresh OTPs or rotated request parameters.
  if (recoverMintByPhone.hit(phoneHash) || recoverMintGlobal.hit('global')) {
    return res.status(429).json({ error: 'Too many recovery sessions have been created. Please wait and try again.', code: 'RECOVERY_SESSION_LIMIT' });
  }

  // Generate fresh session token for the same human identity: the recovered
  // session carries the verified phone identity so the per-guest upload quota
  // aggregates across all of this guest's sessions (RT-1 quota binding).
  const { token } = createGuestSession(eventId, matchedSession.displayName, {
    phoneNumberHash: phoneHash,
    isVerified: true,
  });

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

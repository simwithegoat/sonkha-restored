import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { hashToken, safeHashEqual } from '../auth.ts';
import { isSupabaseConfigured as defaultIsSupabaseConfigured } from '../db.ts';

// ============================================================================
// TA-1a — Organizer Authentication Middleware & Session Boundary
//
// Official session decisions:
// - HttpOnly session cookie (never readable by frontend JS)
// - Secure cookies in production (NODE_ENV === 'production')
// - SameSite=Strict
// - 12-hour absolute session expiry
// - 2-hour idle session expiry
// - Deliberate CSRF protection on state-changing requests (header token
//   verified against server-side hash + optional cookie double-submit + Origin
//   check when present — never relying on SameSite alone)
// - Server-side session validation and explicit revocation on logout
// - Session fixation prevention (always rotates to a fresh token and revokes
//   any previously presented session cookie on issuance)
//
// Architecture boundary (TA-1b):
// Supabase Auth email OTP (8-digit) and invite-only registration belong to
// TA-1b. This module establishes the typed identity contract, cookie/session
// lifecycle, CSRF guard, and middleware boundary without pretending Supabase
// Auth OTP is wired yet.
// ============================================================================

export const ORGANIZER_SESSION_COOKIE = 'sonkha_org_session';
export const ORGANIZER_CSRF_COOKIE = 'sonkha_org_csrf';
export const ORGANIZER_CSRF_HEADER = 'x-csrf-token';

export const ORGANIZER_SESSION_ABSOLUTE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
export const ORGANIZER_SESSION_IDLE_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export type OrganizerAuthSource = 'supabase' | 'preview';
export type OrganizerRole = 'owner' | 'manager';

/**
 * Authoritative organizer identity attached to validated Express requests.
 * Populated exclusively from a verified server-side session record — never
 * from request bodies, query strings, or client-supplied identity headers.
 */
export interface AuthenticatedOrganizer {
  id: string;
  email: string;
  name: string;
  role: OrganizerRole;
  sessionId: string;
  source: OrganizerAuthSource;
}

/**
 * Server-side session record. Raw session tokens and raw CSRF tokens are
 * never stored or logged; only salted SHA-256 digests are persisted.
 */
export interface OrganizerSessionRecord {
  sessionId: string;
  tokenHash: string;
  csrfTokenHash: string;
  organizer: AuthenticatedOrganizer;
  createdAt: number;
  lastActivityAt: number;
  absoluteExpiresAt: number;
  idleExpiresAt: number;
  revokedAt?: number;
}

/**
 * Persistence boundary for organizer sessions. Defaults to an in-memory map
 * for TA-1a / local preview / tests. TA-1b may provide a durable store
 * implementation without modifying the middleware contract.
 */
export interface OrganizerSessionStore {
  set(record: OrganizerSessionRecord): void;
  getByTokenHash(tokenHash: string): OrganizerSessionRecord | undefined;
  deleteByTokenHash(tokenHash: string): void;
}

/**
 * Contract for TA-1b Supabase Auth OTP integration. Not implemented in TA-1a.
 */
export interface OrganizerIdentityVerifier {
  verifyAndLoadOrganizer(accessToken: string): Promise<Omit<AuthenticatedOrganizer, 'sessionId'> | null>;
}

declare global {
  namespace Express {
    interface Request {
      organizer?: AuthenticatedOrganizer;
      organizerSession?: OrganizerSessionRecord;
    }
  }
}

export class InMemoryOrganizerSessionStore implements OrganizerSessionStore {
  private readonly records = new Map<string, OrganizerSessionRecord>();

  set(record: OrganizerSessionRecord): void {
    this.records.set(record.tokenHash, record);
  }

  getByTokenHash(tokenHash: string): OrganizerSessionRecord | undefined {
    return this.records.get(tokenHash);
  }

  deleteByTokenHash(tokenHash: string): void {
    this.records.delete(tokenHash);
  }

  clear(): void {
    this.records.clear();
  }

  get size(): number {
    return this.records.size;
  }
}

export interface OrganizerAuthDeps {
  store?: OrganizerSessionStore;
  now?: () => number;
  env?: NodeJS.ProcessEnv;
  isSupabaseConfigured?: boolean;
  allowedOrigins?: string[];
  absoluteTtlMs?: number;
  idleTtlMs?: number;
}

/**
 * Preview/test authentication is strictly isolated: it may ONLY be enabled
 * when NODE_ENV !== 'production' AND Supabase is NOT configured.
 */
export function isPreviewAuthAllowed(
  env: NodeJS.ProcessEnv = process.env,
  supabaseConfigured: boolean = defaultIsSupabaseConfigured,
): boolean {
  return env.NODE_ENV !== 'production' && !supabaseConfigured;
}

export function isSecureCookieEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === 'production';
}

/**
 * Minimal RFC 6265 Cookie header parser. Returns a map of cookie name -> value.
 * Malformed pairs are safely ignored.
 */
export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;

  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = pair.slice(0, eqIndex).trim();
    if (!name) continue;
    const rawValue = pair.slice(eqIndex + 1).trim();
    try {
      result[name] = decodeURIComponent(rawValue);
    } catch {
      result[name] = rawValue;
    }
  }
  return result;
}

export interface CookieOptions {
  secure: boolean;
  maxAgeSeconds: number;
  nowMs?: number;
}

export function buildSessionCookie(token: string, opts: CookieOptions): string {
  const maxAge = Math.max(0, Math.floor(opts.maxAgeSeconds));
  const baseNow = opts.nowMs ?? Date.now();
  const expires = new Date(baseNow + maxAge * 1000).toUTCString();
  const parts = [
    `${ORGANIZER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAge}`,
    `Expires=${expires}`,
  ];
  if (opts.secure) parts.push('Secure');
  return parts.join('; ');
}

export function buildClearSessionCookie(secure: boolean): string {
  const parts = [
    `${ORGANIZER_SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/**
 * Readable CSRF cookie (intentionally NOT HttpOnly) so the SPA can copy its
 * value into the `x-csrf-token` request header during TA-1f. Verified on the
 * server against the session's stored `csrfTokenHash`.
 */
export function buildCsrfCookie(csrfToken: string, opts: CookieOptions): string {
  const maxAge = Math.max(0, Math.floor(opts.maxAgeSeconds));
  const baseNow = opts.nowMs ?? Date.now();
  const expires = new Date(baseNow + maxAge * 1000).toUTCString();
  const parts = [
    `${ORGANIZER_CSRF_COOKIE}=${encodeURIComponent(csrfToken)}`,
    'Path=/',
    'SameSite=Strict',
    `Max-Age=${maxAge}`,
    `Expires=${expires}`,
  ];
  if (opts.secure) parts.push('Secure');
  return parts.join('; ');
}

export function buildClearCsrfCookie(secure: boolean): string {
  const parts = [
    `${ORGANIZER_CSRF_COOKIE}=`,
    'Path=/',
    'SameSite=Strict',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function appendSetCookie(res: Response, cookieValue: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', [cookieValue]);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieValue]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieValue]);
  }
}

export function setOrganizerAuthCookies(
  res: Response,
  sessionToken: string,
  csrfToken: string,
  opts: CookieOptions,
): void {
  appendSetCookie(res, buildSessionCookie(sessionToken, opts));
  appendSetCookie(res, buildCsrfCookie(csrfToken, opts));
}

export function clearOrganizerAuthCookies(res: Response, secure: boolean): void {
  appendSetCookie(res, buildClearSessionCookie(secure));
  appendSetCookie(res, buildClearCsrfCookie(secure));
}

function extractOriginHost(headerValue: string): string | null {
  try {
    return new URL(headerValue).origin;
  } catch {
    return null;
  }
}

function isOriginAllowed(req: Request, allowedOrigins?: string[]): boolean {
  const originHeader = req.headers.origin;
  const refererHeader = req.headers.referer;

  const candidate =
    typeof originHeader === 'string' && originHeader.length > 0
      ? originHeader
      : typeof refererHeader === 'string' && refererHeader.length > 0
        ? refererHeader
        : null;

  // If neither Origin nor Referer is present (e.g. non-browser API client),
  // CSRF protection still requires the validated header token.
  if (!candidate) return true;

  const candidateOrigin = extractOriginHost(candidate);
  if (!candidateOrigin) return false;

  if (allowedOrigins && allowedOrigins.length > 0) {
    return allowedOrigins.includes(candidateOrigin);
  }

  const host = req.headers.host;
  if (!host) return false;
  try {
    const candidateUrl = new URL(candidateOrigin);
    return candidateUrl.host === host;
  } catch {
    return false;
  }
}

export const defaultOrganizerSessionStore = new InMemoryOrganizerSessionStore();

export interface IssuedOrganizerSession {
  sessionToken: string;
  csrfToken: string;
  record: OrganizerSessionRecord;
}

export type SessionValidationResult =
  | { ok: true; record: OrganizerSessionRecord }
  | { ok: false; reason: 'missing' | 'invalid' | 'revoked' | 'expired_absolute' | 'expired_idle' | 'preview_disabled' };

/**
 * Factory creating the organizer auth & CSRF middleware bundle with
 * injectable dependencies for deterministic security testing.
 */
export function createOrganizerAuthBoundary(deps: OrganizerAuthDeps = {}) {
  const store = deps.store ?? defaultOrganizerSessionStore;
  const nowFn = deps.now ?? (() => Date.now());
  const env = deps.env ?? process.env;
  const supabaseConfigured = deps.isSupabaseConfigured ?? defaultIsSupabaseConfigured;
  const absoluteTtlMs = deps.absoluteTtlMs ?? ORGANIZER_SESSION_ABSOLUTE_TTL_MS;
  const idleTtlMs = deps.idleTtlMs ?? ORGANIZER_SESSION_IDLE_TTL_MS;
  const allowedOrigins = deps.allowedOrigins;

  function canUsePreviewAuth(): boolean {
    return isPreviewAuthAllowed(env, supabaseConfigured);
  }

  function revokeSessionToken(sessionToken: string | undefined): void {
    if (!sessionToken) return;
    const tokenHash = hashToken(sessionToken);
    const existing = store.getByTokenHash(tokenHash);
    if (existing) {
      existing.revokedAt = nowFn();
      store.deleteByTokenHash(tokenHash);
    }
  }

  /**
   * Issues a brand-new server-side organizer session and CSRF token.
   * Always generates fresh random tokens and revokes any prior session token
   * presented during authentication to prevent session fixation.
   */
  function issueSession(
    identity: Omit<AuthenticatedOrganizer, 'sessionId'>,
    opts?: { previousSessionToken?: string },
  ): IssuedOrganizerSession {
    if (identity.source === 'preview' && !canUsePreviewAuth()) {
      throw new Error('Preview organizer authentication is disabled in this environment.');
    }

    // Session fixation defense: always invalidate any prior session cookie.
    if (opts?.previousSessionToken) {
      revokeSessionToken(opts.previousSessionToken);
    }

    const now = nowFn();
    const sessionToken = crypto.randomBytes(32).toString('hex');
    const csrfToken = crypto.randomBytes(32).toString('hex');
    const sessionId = crypto.randomUUID();

    const organizer: AuthenticatedOrganizer = {
      id: identity.id,
      email: identity.email,
      name: identity.name,
      role: identity.role,
      source: identity.source,
      sessionId,
    };

    const record: OrganizerSessionRecord = {
      sessionId,
      tokenHash: hashToken(sessionToken),
      csrfTokenHash: hashToken(csrfToken),
      organizer,
      createdAt: now,
      lastActivityAt: now,
      absoluteExpiresAt: now + absoluteTtlMs,
      idleExpiresAt: now + Math.min(idleTtlMs, absoluteTtlMs),
    };

    store.set(record);
    return { sessionToken, csrfToken, record };
  }

  function validateSession(sessionToken: string | undefined): SessionValidationResult {
    if (!sessionToken || sessionToken.trim().length === 0) {
      return { ok: false, reason: 'missing' };
    }

    const tokenHash = hashToken(sessionToken);
    const record = store.getByTokenHash(tokenHash);
    if (!record) {
      return { ok: false, reason: 'invalid' };
    }

    if (record.revokedAt !== undefined) {
      store.deleteByTokenHash(tokenHash);
      return { ok: false, reason: 'revoked' };
    }

    if (record.organizer.source === 'preview' && !canUsePreviewAuth()) {
      store.deleteByTokenHash(tokenHash);
      return { ok: false, reason: 'preview_disabled' };
    }

    const now = nowFn();
    if (now >= record.absoluteExpiresAt) {
      store.deleteByTokenHash(tokenHash);
      return { ok: false, reason: 'expired_absolute' };
    }

    if (now >= record.idleExpiresAt) {
      store.deleteByTokenHash(tokenHash);
      return { ok: false, reason: 'expired_idle' };
    }

    // Refresh idle expiry ONLY after successful validation; never extend absolute expiry.
    record.lastActivityAt = now;
    record.idleExpiresAt = Math.min(now + idleTtlMs, record.absoluteExpiresAt);
    store.set(record);

    return { ok: true, record };
  }

  function attachSessionCookies(res: Response, issued: IssuedOrganizerSession): void {
    setOrganizerAuthCookies(res, issued.sessionToken, issued.csrfToken, {
      secure: isSecureCookieEnv(env),
      maxAgeSeconds: Math.floor(absoluteTtlMs / 1000),
      nowMs: nowFn(),
    });
  }

  /**
   * Express middleware requiring a valid server-side organizer session cookie.
   * Ignores any identity, role, or ownership supplied in body, query, or
   * arbitrary headers.
   */
  function requireOrganizerAuth(req: Request, res: Response, next: NextFunction): void {
    const cookies = parseCookies(req.headers.cookie);
    const sessionToken = cookies[ORGANIZER_SESSION_COOKIE];

    const validation = validateSession(sessionToken);
    if (!validation.ok) {
      const code =
        validation.reason === 'expired_absolute' || validation.reason === 'expired_idle'
          ? 'SESSION_EXPIRED'
          : 'UNAUTHENTICATED';
      res.status(401).json({
        error: 'Organizer authentication required.',
        code,
      });
      return;
    }

    req.organizer = { ...validation.record.organizer };
    req.organizerSession = validation.record;
    next();
  }

  /**
   * Express middleware enforcing CSRF protection on state-changing requests
   * for cookie-authenticated organizer sessions. Must run after requireOrganizerAuth.
   */
  function requireCsrf(req: Request, res: Response, next: NextFunction): void {
    if (!STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const session = req.organizerSession;
    if (!session) {
      res.status(401).json({
        error: 'Organizer authentication required.',
        code: 'UNAUTHENTICATED',
      });
      return;
    }

    if (!isOriginAllowed(req, allowedOrigins)) {
      res.status(403).json({
        error: 'Cross-origin request rejected.',
        code: 'CSRF_ORIGIN_INVALID',
      });
      return;
    }

    const headerValue = req.headers[ORGANIZER_CSRF_HEADER];
    const submittedToken = typeof headerValue === 'string' ? headerValue.trim() : '';
    if (!submittedToken) {
      res.status(403).json({
        error: 'CSRF token required.',
        code: 'CSRF_TOKEN_MISSING',
      });
      return;
    }

    // Primary check: submitted header token must match the server-stored hash.
    const submittedHash = hashToken(submittedToken);
    if (!safeHashEqual(submittedHash, session.csrfTokenHash)) {
      res.status(403).json({
        error: 'Invalid CSRF token.',
        code: 'CSRF_TOKEN_INVALID',
      });
      return;
    }

    // Defense-in-depth: if the CSRF cookie is also present, it must match too.
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[ORGANIZER_CSRF_COOKIE];
    if (cookieToken !== undefined && !safeHashEqual(hashToken(cookieToken), session.csrfTokenHash)) {
      res.status(403).json({
        error: 'CSRF cookie mismatch.',
        code: 'CSRF_TOKEN_INVALID',
      });
      return;
    }

    next();
  }

  /**
   * Invalidates the server-side organizer session and clears auth cookies.
   */
  function logout(req: Request, res: Response): void {
    const cookies = parseCookies(req.headers.cookie);
    revokeSessionToken(cookies[ORGANIZER_SESSION_COOKIE]);
    clearOrganizerAuthCookies(res, isSecureCookieEnv(env));
    res.status(200).json({ success: true });
  }

  return {
    store,
    canUsePreviewAuth,
    issueSession,
    validateSession,
    revokeSessionToken,
    attachSessionCookies,
    requireOrganizerAuth,
    requireCsrf,
    logout,
  };
}

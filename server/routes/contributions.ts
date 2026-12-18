import { Router, type Request, type Response } from 'express';
import crypto from 'crypto';
import { inMemoryStore } from '../db.ts';
import { validateGuestSession } from '../auth.ts';
import type { Contribution, ContributorRole } from '../types.ts';

export const contributionsRouter = Router();

// Allowed image types
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
const MAX_BYTE_SIZE = 25 * 1024 * 1024; // 25 MB

// Phase A.1 media validation: content is decided by MAGIC BYTES, never by the
// client-supplied MIME type or filename. The stored MIME metadata is derived
// from the sniffed signature.

/** Common browser alias normalized before allowlist/family checks. */
function normalizeDeclaredMime(mime: string): string {
  const lower = mime.toLowerCase().trim();
  return lower === 'image/jpg' ? 'image/jpeg' : lower;
}

/**
 * Identify an image from its file signature (magic bytes).
 * Returns the canonical content-derived MIME type, or null when the bytes are
 * not a supported image (HTML, SVG, XML, text, garbage, truncated headers).
 */
function sniffImageMime(buffer: Buffer): string | null {
  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WEBP: "RIFF" .... "WEBP"
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  // HEIC/HEIF: ISO-BMFF "ftyp" box at offset 4 with an image brand
  if (buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buffer.toString('ascii', 8, 12);
    if (brand === 'heic' || brand === 'heix' || brand === 'hevc' || brand === 'hevx' ||
        brand === 'heim' || brand === 'heis' || brand === 'hevm' || brand === 'hevs') {
      return 'image/heic';
    }
    if (brand === 'mif1' || brand === 'msf1' || brand === 'heif') {
      return 'image/heif';
    }
    return null;
  }
  return null;
}

/** Comparison family so HEIC/HEIF (and the image/jpg alias) tolerate each other. */
function mimeFamily(mime: string): string | null {
  switch (mime) {
    case 'image/jpeg': return 'jpeg';
    case 'image/png': return 'png';
    case 'image/webp': return 'webp';
    case 'image/heic':
    case 'image/heif': return 'heic';
    default: return null;
  }
}

// Phase A.2 input validation: untrusted JSON fields are runtime-checked before
// use or persistence. Unexpected types and oversized values are rejected with
// 400 rather than being carried through TypeScript casts.
const MAX_IDEMPOTENCY_KEY_LENGTH = 200;
const MAX_FILE_NAME_LENGTH = 255;
const MAX_CAPTION_LENGTH = 2000;
const MAX_DIMENSION_PX = 20000;

function isBoundedString(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength;
}

function isValidDimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_DIMENSION_PX;
}

/** Body `token` must be a string when present (empty string = not provided). */
function bodyTokenIsTyped(req: Request): boolean {
  const raw = (req.body ?? {}) as Record<string, unknown>;
  return raw.token === undefined || raw.token === null || typeof raw.token === 'string';
}

// Phase A.3 (Finding 1): static fallback SVG — NO user-controlled content is
// interpolated. The previous templates inlined `contribution.contributorName`
// (guest-controlled display name) into <text> markup on BOTH media endpoints,
// a stored SVG/HTML injection vector (SEC-02.8 class). The placeholder is now
// fully static; hostile display names can never reach the response body.
const FALLBACK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">
  <rect width="800" height="600" fill="#FBF9F5"/>
  <rect x="20" y="20" width="760" height="560" rx="32" fill="#FFFFFF" stroke="#E7E5E4" stroke-width="2"/>
  <circle cx="400" cy="260" r="70" fill="#2D4A3E" fill-opacity="0.08" stroke="#C85A32" stroke-width="3"/>
  <path d="M400 225 L400 295 M365 260 L435 260" stroke="#C85A32" stroke-width="4" stroke-linecap="round"/>
  <text x="400" y="390" fill="#1C1917" font-family="'Playfair Display', Georgia, serif" font-weight="bold" font-size="28" text-anchor="middle">Sonkha Moment</text>
  <text x="400" y="425" fill="#78716C" font-family="'Plus Jakarta Sans', system-ui, sans-serif" font-size="16" text-anchor="middle">Accepted Moment</text>
</svg>`;

/**
 * Shared placeholder responder for BOTH media-serving endpoints (this
 * router's GET /media/:id and server.ts's GET /api/media/:id). Correct
 * content type plus security headers: nosniff and a CSP that forbids any
 * active content, so the response cannot execute markup even when opened
 * directly as a document.
 */
export function sendFallbackSvg(res: Response): Response {
  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.send(FALLBACK_SVG);
}

export const PENDING_UPLOAD_TTL_MS = 15 * 60 * 1000; // 15 minutes

// Helper: release abandoned pending upload reservations
export function releaseExpiredPendingUploads(eventId?: string) {
  const now = Date.now();
  for (const [, c] of inMemoryStore.contributions.entries()) {
    if (c.state === 'pending_upload') {
      if (!eventId || c.eventId === eventId) {
        const age = now - new Date(c.createdAt).getTime();
        if (age > PENDING_UPLOAD_TTL_MS) {
          c.state = 'rejected';
          c.deletedAt = new Date().toISOString();
        }
      }
    }
  }
}

// Helper: compute event capacity stats
export function getEventCapacityStats(eventId: string) {
  releaseExpiredPendingUploads(eventId);
  const event = inMemoryStore.events.get(eventId);
  if (!event) return null;

  const contributions = Array.from(inMemoryStore.contributions.values())
    .filter(c => c.eventId === eventId);

  const acceptedCount = contributions.filter(c => c.state === 'accepted').length;
  const pendingCount = contributions.filter(c => c.state === 'pending_upload').length;
  const totalReserved = acceptedCount + pendingCount;

  const totalAllowedCapacity = event.hardCapacity + event.overflowBuffer;
  const isOverflowActive = totalReserved >= event.hardCapacity;
  const isFullyExhausted = totalReserved >= totalAllowedCapacity;

  return {
    hardCapacity: event.hardCapacity,
    overflowBuffer: event.overflowBuffer,
    totalAllowedCapacity,
    acceptedCount,
    pendingCount,
    totalReserved,
    isOverflowActive,
    isFullyExhausted,
    percentage: Math.min(100, Math.round((totalReserved / event.hardCapacity) * 100)),
  };
}

// Helper: compute active contributions for a guest session (guests only)
export function getGuestActiveCount(guestSessionId: string, eventId: string): number {
  releaseExpiredPendingUploads(eventId);
  return Array.from(inMemoryStore.contributions.values())
    .filter(c => c.eventId === eventId && c.guestSessionId === guestSessionId && c.contributorRole === 'guest' &&
      (c.state === 'accepted' || c.state === 'pending_upload')
    ).length;
}

// Phase A.3 follow-up (RT-1): per-guest quota must NOT reset by minting extra
// sessions through recovery. For a phone-verified guest the active count is
// aggregated across every session sharing the same phone identity in the same
// event (recovered sessions carry the verified phone hash). Unverified QR/PIN
// guests keep the plain per-session budget — phone verification stays optional
// and no phone is required to join or upload.
export function getGuestQuotaCount(session: { id: string; phoneNumberHash?: string }, eventId: string): number {
  releaseExpiredPendingUploads(eventId);
  const isActive = (c: { eventId: string; guestSessionId: string; contributorRole: string; state: string }) =>
    c.eventId === eventId && c.contributorRole === 'guest' &&
    (c.state === 'accepted' || c.state === 'pending_upload');

  if (session.phoneNumberHash) {
    const sessionIds = new Set<string>([session.id]);
    for (const s of inMemoryStore.guestSessions.values()) {
      if (s.eventId === eventId && s.phoneNumberHash === session.phoneNumberHash) {
        sessionIds.add(s.id);
      }
    }
    return Array.from(inMemoryStore.contributions.values())
      .filter(c => isActive(c as never) && sessionIds.has((c as { guestSessionId: string }).guestSessionId))
      .length;
  }
  return Array.from(inMemoryStore.contributions.values())
    .filter(c => isActive(c as never) && (c as { guestSessionId: string }).guestSessionId === session.id)
    .length;
}

// SEC-01 helper: guest identity comes only from a cryptographically issued
// token (Authorization: Bearer header or the sonkha_guest_token cookie).
function extractGuestToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : undefined;
  const cookieToken = (req.cookies as Record<string, string> | undefined)?.sonkha_guest_token;
  return bearer || cookieToken;
}

// GET /api/contributions - list accepted contributions for live album
contributionsRouter.get('/', (req: Request, res: Response) => {
  const eventId = req.query.eventId as string;

  if (!eventId) {
    return res.status(400).json({ error: 'eventId is required' });
  }

  let event = inMemoryStore.events.get(eventId);
  if (!event) {
    const resolvedId = inMemoryStore.accessCodes.get(eventId.toUpperCase());
    if (resolvedId) event = inMemoryStore.events.get(resolvedId);
  }

  // SEC-01: the viewer's guest identity is derived exclusively from a
  // validated token with event binding. The legacy ?guestSessionId= query
  // parameter is client-claimed and is IGNORED for identity purposes.
  let guestSessionId: string | undefined;
  const listToken = extractGuestToken(req);
  if (listToken) {
    const listSession = validateGuestSession(listToken, event?.id ?? eventId);
    if (!listSession) {
      return res.status(401).json({ error: 'Invalid or expired guest session token.' });
    }
    guestSessionId = listSession.id;
  }

  // Filter contributions
  const allEventContributions = Array.from(inMemoryStore.contributions.values())
    .filter(c => c.eventId === eventId || (event && c.eventId === event.id));

  // Live album shows accepted contributions
  const acceptedContributions = allEventContributions
    .filter(c => c.state === 'accepted')
    .sort((a, b) => new Date(b.acceptedAt || b.createdAt).getTime() - new Date(a.acceptedAt || a.createdAt).getTime())
    .map(c => ({
      id: c.id,
      eventId: c.eventId,
      guestSessionId: c.guestSessionId,
      contributorName: c.contributorName,
      contributorRole: c.contributorRole,
      userId: c.userId,
      caption: c.caption,
      createdAt: c.createdAt,
      acceptedAt: c.acceptedAt,
      width: c.width || 1200,
      height: c.height || 900,
      mediaUrl: `/api/media/${c.id}`,
      thumbnailUrl: `/api/media/${c.id}?thumb=true`,
      isOwn: guestSessionId ? (c.guestSessionId === guestSessionId && c.contributorRole === 'guest') : false,
    }));

  // Also include the guest's own contributions (including pending or local states)
  const myContributions = guestSessionId
    ? allEventContributions
        .filter(c => c.guestSessionId === guestSessionId && c.contributorRole === 'guest' && c.state !== 'deleted')
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .map(c => ({
          ...c,
          mediaUrl: `/api/media/${c.id}`,
        }))
    : [];

  const stats = event ? getEventCapacityStats(event.id) : {
    hardCapacity: 5000,
    overflowBuffer: 500,
    totalAllowedCapacity: 5500,
    acceptedCount: acceptedContributions.length,
    pendingCount: 0,
    totalReserved: acceptedContributions.length,
    isOverflowActive: false,
    isFullyExhausted: false,
    percentage: Math.min(100, Math.round((acceptedContributions.length / 5000) * 100)),
  };

  res.json({
    contributions: acceptedContributions,
    myContributions,
    stats,
  });
});

// POST /api/contributions/upload-intent
// Atomically checks capacity and reserves slot (pending upload)
contributionsRouter.post('/upload-intent', (req: Request, res: Response) => {
  // SEC-01: organizerRole, contributorRole, userId and guestSessionId are
  // deliberately NOT read from the request body. Roles and identity are
  // derived exclusively from a cryptographically validated guest token.
  const {
    eventId,
    token,
    idempotencyKey,
    fileName,
    mimeType,
    byteSize,
    width,
    height,
    caption,
  } = req.body;

  if (!eventId || typeof idempotencyKey !== 'string' || !idempotencyKey) {
    return res.status(400).json({ error: 'eventId and idempotencyKey are required' });
  }

  // Phase A.2: runtime validation of untrusted fields (types AND bounds).
  if (typeof eventId !== 'string') {
    return res.status(400).json({ error: 'eventId must be a string.' });
  }
  if (idempotencyKey.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    return res.status(400).json({ error: 'idempotencyKey is too long.' });
  }
  if (!bodyTokenIsTyped(req)) {
    return res.status(400).json({ error: 'token must be a string.' });
  }
  if (fileName !== undefined && fileName !== null && (typeof fileName !== 'string' || fileName.length > MAX_FILE_NAME_LENGTH)) {
    return res.status(400).json({ error: `fileName must be a string of at most ${MAX_FILE_NAME_LENGTH} characters.` });
  }
  if (caption !== undefined && caption !== null && (typeof caption !== 'string' || caption.length > MAX_CAPTION_LENGTH)) {
    return res.status(400).json({ error: `caption must be a string of at most ${MAX_CAPTION_LENGTH} characters.` });
  }
  if (byteSize !== undefined && byteSize !== null &&
      (typeof byteSize !== 'number' || !Number.isFinite(byteSize) || byteSize < 0 || byteSize > MAX_BYTE_SIZE)) {
    return res.status(400).json({ error: 'byteSize must be a number between 0 and 25MB.' });
  }
  if (width !== undefined && width !== null && !isValidDimension(width)) {
    return res.status(400).json({ error: `width must be an integer between 1 and ${MAX_DIMENSION_PX}.` });
  }
  if (height !== undefined && height !== null && !isValidDimension(height)) {
    return res.status(400).json({ error: `height must be an integer between 1 and ${MAX_DIMENSION_PX}.` });
  }

  let event = inMemoryStore.events.get(eventId);
  if (!event) {
    const resolvedId = inMemoryStore.accessCodes.get(eventId.toUpperCase());
    if (resolvedId) event = inMemoryStore.events.get(resolvedId);
  }

  // Phase A.3 (Finding 2): unknown events are rejected outright. No implicit
  // event fabrication, no hidden fallback — an unknown id must never mutate
  // server state. Resolution (including access-code aliases) happens BEFORE
  // authentication and any reservation side effects.
  if (!event) {
    return res.status(404).json({ error: 'Event not found' });
  }

  // Check event status
  if (event.status === 'completed') {
    return res.status(403).json({
      error: 'This event has concluded. New contributions are closed.',
      code: 'EVENT_NOT_LIVE',
    });
  }

  // Check album status
  if (event.albumStatus === 'expired') {
    return res.status(403).json({
      error: 'This event album has expired.',
      code: 'ALBUM_EXPIRED',
    });
  }

  // Phase A.2 (M1): release abandoned reservations BEFORE the idempotency
  // lookup so a stale pending reservation is never mistaken for an active one.
  // A terminal (rejected/deleted) reservation must never be revived — the retry
  // proceeds to a FRESH reservation below instead.
  releaseExpiredPendingUploads(event.id);

  // SEC-01: identity and role are derived EXCLUSIVELY from a cryptographically
  // validated guest token with mandatory event binding. Client-supplied
  // organizerRole/contributorRole/userId/guestSessionId are ignored entirely --
  // they can never grant identity or privileges. Anonymous uploads are
  // rejected (missing or invalid credentials -> 401). Organizer/manager
  // uploads will require organizer authentication (Phase B).
  let role: ContributorRole = 'guest';
  let contributorName = 'Guest';
  let guestSessionId: string | undefined;
  let userId: string | undefined;

  const effectiveToken = token || extractGuestToken(req);
  const session = effectiveToken ? validateGuestSession(effectiveToken, event.id) : null;
  if (!session) {
    return res.status(401).json({ error: 'A valid guest session is required to upload.' });
  }
  guestSessionId = session.id;
  contributorName = session.displayName;
  role = 'guest';

  // Idempotency semantics (Phase A.1 + A.2 / M1), scoped to the RESOLVED
  // (canonical) event id AND the authenticated guest session:
  //   - pending_upload (active) -> same reservation returned (retry-safe).
  //   - accepted (completed)   -> same record returned; confirm is idempotent
  //     and never overwrites media/metadata (no duplicate uploads).
  //   - rejected / deleted (terminal) -> NOT matched: the terminal record is
  //     preserved untouched and the retry receives a FRESH reservation after
  //     quota and capacity checks. A terminal record can never trap a key.
  // A key used by another guest never resolves to that guest's contribution:
  // no cross-guest replay, no key squatting, no foreign contribution IDs.
  const existing = Array.from(inMemoryStore.contributions.values())
    .find(c => c.eventId === event.id && c.guestSessionId === session.id && c.idempotencyKey === idempotencyKey &&
      (c.state === 'pending_upload' || c.state === 'accepted'));

  if (existing) {
    return res.json({
      intentGranted: true,
      contributionId: existing.id,
      state: existing.state,
      alreadyExists: true,
      uploadUrl: `/api/contributions/${existing.id}/upload`,
    });
  }

  // Per-guest limit check (ONLY applies to guests, never hosts or managers).
  // RT-1: phone-verified guests are quota-bound to their identity across all
  // sessions — recovery-minted sessions cannot reset the 20-photo budget.
  if (role === 'guest' && guestSessionId) {
    const activeCount = getGuestQuotaCount(session, event.id);
    if (activeCount >= event.maxContributionsPerGuest) {
      return res.status(429).json({
        error: `You have reached your limit of ${event.maxContributionsPerGuest} photos. Remove an existing photo to share another.`,
        code: 'GUEST_LIMIT_REACHED',
        currentCount: activeCount,
        maxAllowed: event.maxContributionsPerGuest,
      });
    }
  }

  // Atomic event capacity check (all accepted/pending contributions count toward event capacity)
  const capacityStats = getEventCapacityStats(event.id);
  if (!capacityStats || capacityStats.isFullyExhausted) {
    return res.status(429).json({
      error: 'The album has reached maximum capacity. The organizers have been notified.',
      code: 'ALBUM_CAPACITY_EXHAUSTED',
    });
  }

  // Validate file metadata
  if (mimeType && !ALLOWED_MIME_TYPES.has(mimeType)) {
    return res.status(400).json({ error: 'Unsupported file type. Only JPEG, PNG, WebP, and HEIC are accepted.' });
  }

  if (byteSize && byteSize > MAX_BYTE_SIZE) {
    return res.status(400).json({ error: 'File size exceeds maximum limit of 25MB.' });
  }

  // Register contribution in 'pending_upload' state (canonical event id)
  const contributionId = crypto.randomUUID();
  const contribution: Contribution = {
    id: contributionId,
    eventId: event.id,
    guestSessionId,
    userId,
    contributorRole: role,
    contributorName,
    idempotencyKey,
    state: 'pending_upload',
    storagePath: `events/${event.id}/${contributionId}`,
    fileName: fileName || 'photo.jpg',
    mimeType: mimeType || 'image/jpeg',
    byteSize: byteSize || 0,
    width,
    height,
    caption: caption?.trim(),
    createdAt: new Date().toISOString(),
  };

  inMemoryStore.contributions.set(contributionId, contribution);

  res.status(201).json({
    intentGranted: true,
    contributionId,
    state: 'pending_upload',
    uploadUrl: `/api/contributions/${contributionId}/upload`,
  });
});

// POST /api/contributions/:id/confirm
// Server confirmation of acceptance. Photo is NOT marked accepted until confirmed.
// Phase A.1 (G3): confirmation requires the OWNING guest's validated token.
// The contribution's session and event come from the stored contribution, never
// from the request body. Deleted/rejected contributions can never be confirmed
// (no state resurrection), accepted ones are never overwritten, and media must
// pass content-based validation (magic bytes) before anything is stored.
contributionsRouter.post('/:id/confirm', (req: Request, res: Response) => {
  const contribution = inMemoryStore.contributions.get(req.params.id);
  if (!contribution) {
    return res.status(404).json({ error: 'Contribution intent not found' });
  }

  // Phase A.2 (M1): synchronize the reservation TTL before state decisions —
  // a slow confirm that arrives after expiry observes the released (rejected)
  // state and can never re-accept a reservation whose slot was already freed.
  releaseExpiredPendingUploads(contribution.eventId);

  // Identity: valid guest token only — body token first, then Authorization
  // header / cookie (same precedence as upload-intent and remove).
  const rawBody = (req.body ?? {}) as Record<string, unknown>;
  if (!bodyTokenIsTyped(req)) {
    return res.status(400).json({ error: 'token must be a string.' });
  }
  const bodyToken = typeof rawBody.token === 'string' ? rawBody.token : undefined;
  const effectiveToken = bodyToken || extractGuestToken(req);
  const session = effectiveToken ? validateGuestSession(effectiveToken, contribution.eventId) : null;
  if (!session) {
    return res.status(401).json({ error: 'Authentication required to confirm an upload.' });
  }
  // Ownership: the confirming session must own the pending contribution.
  if (session.id !== contribution.guestSessionId) {
    return res.status(403).json({ error: 'You are not authorized to confirm this upload.' });
  }

  // State machine — explicit eligibility allowlist (Phase A.2 / G3):
  //   - accepted       -> idempotent 200 alreadyConfirmed for the owner's
  //     retry; media and metadata are NEVER overwritten (immutable).
  //   - pending_upload -> the only confirmable state; proceeds to media
  //     validation below.
  //   - anything else (deleted, rejected, unexpected/corrupt) -> 409; no
  //     state resurrection and no blind fall-through.
  if (contribution.state === 'accepted') {
    const stats = getEventCapacityStats(contribution.eventId);
    return res.json({
      success: true,
      alreadyConfirmed: true,
      contribution: {
        id: contribution.id,
        state: 'accepted',
        acceptedAt: contribution.acceptedAt,
        mediaUrl: `/api/media/${contribution.id}`,
      },
      stats,
    });
  }
  if (contribution.state !== 'pending_upload') {
    return res.status(409).json({
      error: 'This contribution can no longer be confirmed.',
      code: 'CONTRIBUTION_NOT_CONFIRMABLE',
    });
  }

  const { fileDataUrl } = rawBody as { fileDataUrl?: unknown };

  // Phase A.2: dimension metadata is runtime-validated, never assumed.
  let width: number | undefined;
  if (rawBody.width !== undefined && rawBody.width !== null) {
    if (!isValidDimension(rawBody.width)) {
      return res.status(400).json({ error: `width must be an integer between 1 and ${MAX_DIMENSION_PX}.` });
    }
    width = rawBody.width;
  }
  let height: number | undefined;
  if (rawBody.height !== undefined && rawBody.height !== null) {
    if (!isValidDimension(rawBody.height)) {
      return res.status(400).json({ error: `height must be an integer between 1 and ${MAX_DIMENSION_PX}.` });
    }
    height = rawBody.height;
  }

  // Media is mandatory and decided by CONTENT (magic bytes). The stored MIME
  // type is derived from the sniffed signature — never from client claims.
  if (typeof fileDataUrl !== 'string' || !fileDataUrl.startsWith('data:')) {
    return res.status(400).json({ error: 'A media data URL is required to confirm an upload.' });
  }
  const matches = fileDataUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
  if (!matches || matches.length !== 3) {
    return res.status(400).json({ error: 'Malformed media payload.' });
  }
  const declaredMime = normalizeDeclaredMime(matches[1]);
  if (!ALLOWED_MIME_TYPES.has(declaredMime)) {
    return res.status(415).json({ error: 'Unsupported file type. Only JPEG, PNG, WebP, and HEIC are accepted.' });
  }
  const buffer = Buffer.from(matches[2], 'base64');
  if (buffer.length === 0) {
    return res.status(400).json({ error: 'Empty media payload.' });
  }
  if (buffer.length > MAX_BYTE_SIZE) {
    return res.status(413).json({ error: 'File size exceeds maximum limit of 25MB.' });
  }
  const sniffedMime = sniffImageMime(buffer);
  if (!sniffedMime || mimeFamily(sniffedMime) !== mimeFamily(declaredMime)) {
    return res.status(415).json({ error: 'File content does not match a supported image format.' });
  }

  inMemoryStore.mediaStorage.set(contribution.id, {
    buffer,
    mimeType: sniffedMime,
    fileName: contribution.fileName,
  });
  contribution.byteSize = buffer.length;
  contribution.mimeType = sniffedMime;

  if (width) contribution.width = width;
  if (height) contribution.height = height;

  // Confirm acceptance
  contribution.state = 'accepted';
  contribution.acceptedAt = new Date().toISOString();

  const stats = getEventCapacityStats(contribution.eventId);

  res.json({
    success: true,
    contribution: {
      id: contribution.id,
      state: 'accepted',
      acceptedAt: contribution.acceptedAt,
      mediaUrl: `/api/media/${contribution.id}`,
    },
    stats,
  });
});

// POST /api/contributions/:id/remove
// Allows a guest to remove their own accepted contribution, or an organizer to moderate
contributionsRouter.post('/:id/remove', (req: Request, res: Response) => {
  const contribution = inMemoryStore.contributions.get(req.params.id);
  if (!contribution) {
    return res.status(404).json({ error: 'Contribution not found' });
  }

  // Phase A.2: body token must be a string when present (rejects type-confused
  // objects/arrays/numbers before any credential evaluation).
  if (!bodyTokenIsTyped(req)) {
    return res.status(400).json({ error: 'token must be a string.' });
  }
  const { token } = req.body;
  const event = inMemoryStore.events.get(contribution.eventId);

  // SEC-01: body-supplied organizerRole can never authorize deletion --
  // organizer moderation will require organizer authentication (Phase B).
  // Identity is derived exclusively from a validated guest token with event
  // binding, and a guest may only remove their OWN contribution regardless of
  // any identifiers supplied in the request body. Missing/invalid credentials
  // -> 401; valid identity without permission -> 403.
  const effectiveToken = token || extractGuestToken(req);
  const session = effectiveToken ? validateGuestSession(effectiveToken, contribution.eventId) : null;

  if (!session) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (session.id !== contribution.guestSessionId) {
    return res.status(403).json({ error: 'You are not authorized to remove this photo.' });
  }

  const actorRole: ContributorRole = 'guest';

  // Prevent deleting photos actively uploading
  if (contribution.state === 'pending_upload' && actorRole !== 'guest') {
    return res.status(400).json({ error: 'Cannot remove a photo that is actively uploading.' });
  }

  // Mark as deleted - releasing capacity and contribution slots
  contribution.state = 'deleted';
  contribution.deletedAt = new Date().toISOString();
  contribution.deletedByRole = actorRole;

  // Clean media storage
  inMemoryStore.mediaStorage.delete(contribution.id);

  // If deleted by organizer, create audit log and guest notification
  if (actorRole !== 'guest') {
    inMemoryStore.activityLogs.push({
      id: crypto.randomUUID(),
      eventId: contribution.eventId,
      actorRole: actorRole as any,
      actorName: 'Event Organizer',
      action: 'contribution_removed_by_organizer',
      metadata: { contributionId: contribution.id, author: contribution.contributorName },
      createdAt: new Date().toISOString(),
    });

    if (contribution.guestSessionId) {
      inMemoryStore.notifications.push({
        id: crypto.randomUUID(),
        eventId: contribution.eventId,
        recipientType: 'guest_session',
        guestSessionId: contribution.guestSessionId,
        title: 'Photo Removed by Organizer',
        message: 'An organizer removed one of your photos. Your contribution slot has been freed.',
        category: 'contribution',
        isRead: false,
        createdAt: new Date().toISOString(),
      });
    }
  }

  res.json({
    success: true,
    message: 'Photo removed successfully. Slot freed.',
  });
});

// Phase A.3 (Finding 1): ONE media-by-id handler serves BOTH media endpoints
// (this router's GET /media/:id and server.ts's GET /api/media/:id), so the
// fallback and security headers cannot drift between them.
export function serveMediaById(req: Request, res: Response): Response | void {
  const media = inMemoryStore.mediaStorage.get(req.params.id);
  if (!media) {
    // Fallback: check contribution placeholder or return generic SVG
    const contribution = inMemoryStore.contributions.get(req.params.id);
    if (contribution && contribution.state === 'accepted') {
      return sendFallbackSvg(res);
    }
    return res.status(404).send('Media not found');
  }

  res.setHeader('Content-Type', media.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.send(media.buffer);
}

contributionsRouter.get('/media/:id', serveMediaById);

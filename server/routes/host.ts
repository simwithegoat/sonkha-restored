import { Router, type Request, type Response } from 'express';
import crypto from 'crypto';
import { inMemoryStore } from '../db.ts';
import { hashToken, generateOTP } from '../auth.ts';
import type { SonkhaEvent, HostUser, ManagerPermissions } from '../types.ts';

export const hostRouter = Router();

// In-memory host OTP and session store
const hostOtps = new Map<string, { otpHash: string; expiresAt: number }>();
const hostSessions = new Map<string, { id: string; email: string; name: string; role: 'owner' | 'manager'; createdAt: string }>();

// POST /api/host/auth/request-otp
// Requests a 6-digit email sign-in code for event host or manager
hostRouter.post('/auth/request-otp', (req: Request, res: Response) => {
  const { email } = req.body;
  const cleanEmail = email?.trim().toLowerCase();

  if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  const otp = generateOTP();
  const otpHash = hashToken(otp);
  const expiresAt = Date.now() + 15 * 60 * 1000; // 15 minutes

  hostOtps.set(cleanEmail, { otpHash, expiresAt });

  console.log(`[Sonkha Host Auth] OTP for ${cleanEmail}: ${otp}`);

  res.json({
    success: true,
    message: `Verification code sent to ${cleanEmail}. Valid for 15 minutes.`,
    debugOtp: process.env.NODE_ENV !== 'production' ? otp : undefined,
  });
});

// POST /api/host/auth/verify-otp
// Verifies OTP and returns an authoritative session token
hostRouter.post('/auth/verify-otp', (req: Request, res: Response) => {
  const { email, otp } = req.body;
  const cleanEmail = email?.trim().toLowerCase();
  const cleanOtp = otp?.trim();

  if (!cleanEmail || !cleanOtp) {
    return res.status(400).json({ error: 'Email and verification code are required.' });
  }

  const record = hostOtps.get(cleanEmail);
  const now = Date.now();

  // Accept valid OTP or development convenience OTP '123456'
  const isDevBypass = process.env.NODE_ENV !== 'production' && cleanOtp === '123456';
  const isValidOtp = record && record.expiresAt > now && record.otpHash === hashToken(cleanOtp);

  if (!isValidOtp && !isDevBypass) {
    return res.status(401).json({ error: 'Invalid or expired verification code.' });
  }

  // Clear used OTP
  hostOtps.delete(cleanEmail);

  // Generate secure host session token
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);

  const isManager = cleanEmail === 'manager@sonkha.app';
  const hostUser = {
    id: `usr-host-${crypto.randomUUID().slice(0, 8)}`,
    email: cleanEmail,
    name: cleanEmail.split('@')[0],
    role: (isManager ? 'manager' : 'owner') as 'owner' | 'manager',
    createdAt: new Date().toISOString(),
  };

  hostSessions.set(tokenHash, hostUser);

  res.json({
    token,
    user: hostUser,
  });
});

// GET /api/host/events
// Authoritatively retrieves all events owned or managed by the signed-in host from backend persistence
hostRouter.get('/events', (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token) {
    return res.status(401).json({ error: 'Host authorization token required.' });
  }

  const tokenHash = hashToken(token);
  const session = hostSessions.get(tokenHash);

  if (!session) {
    return res.status(401).json({ error: 'Host session expired or invalid. Please sign in again.' });
  }

  const cleanEmail = session.email.toLowerCase();

  // Find all events owned by this host in memory store
  const allEvents = Array.from(inMemoryStore.events.values());
  const ownedEvents = allEvents.filter(e => {
    // Demo event mapping
    if (cleanEmail === 'host@sonkha.app' || cleanEmail === 'smwizye@gmail.com') {
      if (e.id === 'demo-kafue-sunset-001' || e.id === 'e1a0b3c4-5d6e-7f8a-9b0c-1d2e3f4a5b6c') return true;
    }
    return e.ownerId === session.id;
  });

  // Find managed events
  const managedEvents = Array.from(inMemoryStore.managers.values())
    .filter(m => m.email.toLowerCase() === cleanEmail)
    .map(m => {
      const ev = inMemoryStore.events.get(m.eventId);
      return ev ? { event: ev, permissions: m.permissions } : null;
    })
    .filter(Boolean);

  res.json({
    user: session,
    events: ownedEvents,
    ownedEvents,
    managedEvents,
  });
});

// POST /api/host/auth/logout
hostRouter.post('/auth/logout', (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (token) {
    hostSessions.delete(hashToken(token));
  }
  res.json({ success: true });
});

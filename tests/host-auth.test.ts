import { describe, it, expect, beforeEach, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'http';
import { hostRouter } from '../server/routes/host';
import { inMemoryStore, seedDefaultEventIfNeeded } from '../server/db';

describe('Host Account Verification & Cross-Device Event Recovery API', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/host', hostRouter);

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const address = server.address();
        if (address && typeof address !== 'string') {
          baseUrl = `http://127.0.0.1:${address.port}/api/host`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  beforeEach(() => {
    inMemoryStore.events.clear();
    inMemoryStore.accessCodes.clear();
    seedDefaultEventIfNeeded();
  });

  it('generates a 6-digit OTP when requesting email authentication', async () => {
    const res = await fetch(`${baseUrl}/auth/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'host@test.com' }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.message).toContain('host@test.com');
    expect(body.debugOtp).toBeDefined();
    expect(body.debugOtp).toMatch(/^\d{6}$/);
  });

  it('rejects invalid or non-existent OTP during verification with 401', async () => {
    const res = await fetch(`${baseUrl}/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'host@test.com', otp: '999999' }),
    });

    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toContain('Invalid or expired');
  });

  it('authenticates host with correct OTP and provides valid session token', async () => {
    // 1. Request OTP
    const otpRes = await fetch(`${baseUrl}/auth/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'organizer@celebrations.com' }),
    });

    const otpData = await otpRes.json();
    const code = otpData.debugOtp;
    expect(code).toBeDefined();

    // 2. Verify with correct OTP
    const verifyRes = await fetch(`${baseUrl}/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'organizer@celebrations.com', otp: code }),
    });

    expect(verifyRes.status).toBe(200);
    const verifyData = await verifyRes.json();
    expect(verifyData.token).toBeDefined();
    expect(verifyData.user.email).toBe('organizer@celebrations.com');

    // 3. Retrieve events with Bearer token
    const token = verifyData.token;
    const eventsRes = await fetch(`${baseUrl}/events`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(eventsRes.status).toBe(200);
    const eventsData = await eventsRes.json();
    expect(Array.isArray(eventsData.events)).toBe(true);
  });
});

import { describe, it, expect, beforeEach, beforeAll, afterAll } from 'vitest';
import express from 'express';
import http from 'http';
import {
  InMemoryOrganizerSessionStore,
  ORGANIZER_CSRF_COOKIE,
  ORGANIZER_CSRF_HEADER,
  ORGANIZER_SESSION_ABSOLUTE_TTL_MS,
  ORGANIZER_SESSION_COOKIE,
  ORGANIZER_SESSION_IDLE_TTL_MS,
  createOrganizerAuthBoundary,
  isPreviewAuthAllowed,
} from '../../server/middleware/organizerAuth.ts';

describe('TA-1a: organizer authentication middleware & session boundary', () => {
  let server: http.Server;
  let baseUrl: string;
  let currentTime: number;
  let store: InMemoryOrganizerSessionStore;
  let auth: ReturnType<typeof createOrganizerAuthBoundary>;

  beforeAll(async () => {
    currentTime = Date.parse('2026-12-24T12:00:00.000Z');
    store = new InMemoryOrganizerSessionStore();
    auth = createOrganizerAuthBoundary({
      store,
      now: () => currentTime,
      env: { NODE_ENV: 'test' },
      isSupabaseConfigured: false,
    });

    const app = express();
    app.use(express.json());

    app.get('/protected', auth.requireOrganizerAuth, (req, res) => {
      res.json({ organizer: req.organizer });
    });

    app.post('/protected-mutation', auth.requireOrganizerAuth, auth.requireCsrf, (req, res) => {
      res.json({ ok: true, organizer: req.organizer });
    });

    app.post('/logout', auth.logout);

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const address = server.address();
        if (address && typeof address !== 'string') {
          baseUrl = `http://127.0.0.1:${address.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    currentTime = Date.parse('2026-12-24T12:00:00.000Z');
    store.clear();
  });

  function issueTestSession(source: 'supabase' | 'preview' = 'supabase') {
    return auth.issueSession({
      id: 'org-verified-001',
      email: 'organizer@example.com',
      name: 'Verified Organizer',
      role: 'owner',
      source,
    });
  }

  it('rejects missing session cookie with 401', async () => {
    const res = await fetch(`${baseUrl}/protected`);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.code).toBe('UNAUTHENTICATED');
  });

  it('rejects invalid session cookie with 401', async () => {
    const res = await fetch(`${baseUrl}/protected`, {
      headers: { Cookie: `${ORGANIZER_SESSION_COOKIE}=nonexistent-token-value` },
    });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.code).toBe('UNAUTHENTICATED');
  });

  it('accepts a valid session and returns authenticated organizer context', async () => {
    const issued = issueTestSession();
    const res = await fetch(`${baseUrl}/protected`, {
      headers: { Cookie: `${ORGANIZER_SESSION_COOKIE}=${issued.sessionToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.organizer).toMatchObject({
      id: 'org-verified-001',
      email: 'organizer@example.com',
      name: 'Verified Organizer',
      role: 'owner',
      source: 'supabase',
    });
    expect(body.organizer.sessionId).toBe(issued.record.sessionId);
  });

  it('enforces 2-hour idle expiry independently of absolute expiry', async () => {
    const issued = issueTestSession();

    // Advance 1h59m — still valid, refreshes idle window
    currentTime += ORGANIZER_SESSION_IDLE_TTL_MS - 60_000;
    const validRes = await fetch(`${baseUrl}/protected`, {
      headers: { Cookie: `${ORGANIZER_SESSION_COOKIE}=${issued.sessionToken}` },
    });
    expect(validRes.status).toBe(200);

    // Advance exactly 2h past last valid activity — idle expired
    currentTime += ORGANIZER_SESSION_IDLE_TTL_MS;
    const expiredRes = await fetch(`${baseUrl}/protected`, {
      headers: { Cookie: `${ORGANIZER_SESSION_COOKIE}=${issued.sessionToken}` },
    });
    expect(expiredRes.status).toBe(401);
    const body = await expiredRes.json();
    expect(body.code).toBe('SESSION_EXPIRED');
    expect(store.size).toBe(0);
  });

  it('enforces 12-hour absolute expiry even when idle activity is refreshed', async () => {
    const issued = issueTestSession();

    // Keep refreshing every 90 minutes up to 10.5 hours
    for (let i = 0; i < 7; i++) {
      currentTime += 90 * 60 * 1000;
      const res = await fetch(`${baseUrl}/protected`, {
        headers: { Cookie: `${ORGANIZER_SESSION_COOKIE}=${issued.sessionToken}` },
      });
      expect(res.status).toBe(200);
    }

    // Move to exactly 12 hours from creation — absolute expiry triggers
    currentTime = issued.record.createdAt + ORGANIZER_SESSION_ABSOLUTE_TTL_MS;
    const expiredRes = await fetch(`${baseUrl}/protected`, {
      headers: { Cookie: `${ORGANIZER_SESSION_COOKIE}=${issued.sessionToken}` },
    });
    expect(expiredRes.status).toBe(401);
    const body = await expiredRes.json();
    expect(body.code).toBe('SESSION_EXPIRED');
    expect(store.size).toBe(0);
  });

  it('ignores forged organizer identity supplied in body, query, and arbitrary headers', async () => {
    const issued = issueTestSession();
    const res = await fetch(
      `${baseUrl}/protected-mutation?ownerId=forged-owner&role=owner&userId=forged-user`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${ORGANIZER_SESSION_COOKIE}=${issued.sessionToken}; ${ORGANIZER_CSRF_COOKIE}=${issued.csrfToken}`,
          [ORGANIZER_CSRF_HEADER]: issued.csrfToken,
          'x-organizer-id': 'forged-header-id',
          'x-user-id': 'forged-header-user',
          'x-role': 'superadmin',
        },
        body: JSON.stringify({
          ownerId: 'forged-body-owner',
          userId: 'forged-body-user',
          role: 'owner',
          email: 'attacker@evil.example',
        }),
      },
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.organizer.id).toBe('org-verified-001');
    expect(body.organizer.email).toBe('organizer@example.com');
    expect(body.organizer.role).toBe('owner');
  });

  it('sets HttpOnly, SameSite=Strict, Path=/, and Secure cookie attributes in production', () => {
    const prodAuth = createOrganizerAuthBoundary({
      store: new InMemoryOrganizerSessionStore(),
      now: () => currentTime,
      env: { NODE_ENV: 'production' },
      isSupabaseConfigured: true,
    });

    const issued = prodAuth.issueSession({
      id: 'org-prod-1',
      email: 'prod@example.com',
      name: 'Prod Organizer',
      role: 'owner',
      source: 'supabase',
    });

    const captured: string[] = [];
    const mockRes = {
      getHeader: () => (captured.length ? captured : undefined),
      setHeader: (_name: string, value: string | string[]) => {
        captured.length = 0;
        captured.push(...(Array.isArray(value) ? value : [value]));
      },
    } as unknown as express.Response;

    prodAuth.attachSessionCookies(mockRes, issued);
    const sessionCookie = captured.find((c) => c.startsWith(`${ORGANIZER_SESSION_COOKIE}=`)) ?? '';
    const csrfCookie = captured.find((c) => c.startsWith(`${ORGANIZER_CSRF_COOKIE}=`)) ?? '';

    const expectedExpires = new Date(currentTime + ORGANIZER_SESSION_ABSOLUTE_TTL_MS).toUTCString();
    expect(sessionCookie).toContain('HttpOnly');
    expect(sessionCookie).toContain('SameSite=Strict');
    expect(sessionCookie).toContain('Path=/');
    expect(sessionCookie).toContain('Secure');
    expect(sessionCookie).toContain(`Max-Age=${ORGANIZER_SESSION_ABSOLUTE_TTL_MS / 1000}`);
    expect(sessionCookie).toContain(`Expires=${expectedExpires}`);

    expect(csrfCookie).not.toContain('HttpOnly');
    expect(csrfCookie).toContain('SameSite=Strict');
    expect(csrfCookie).toContain('Path=/');
    expect(csrfCookie).toContain('Secure');
    expect(csrfCookie).toContain(`Expires=${expectedExpires}`);
  });

  it('sets Secure on production logout-clearing cookies', () => {
    const prodAuth = createOrganizerAuthBoundary({
      store: new InMemoryOrganizerSessionStore(),
      now: () => currentTime,
      env: { NODE_ENV: 'production' },
      isSupabaseConfigured: true,
    });

    const issued = prodAuth.issueSession({
      id: 'org-prod-logout',
      email: 'prod@example.com',
      name: 'Prod Organizer',
      role: 'owner',
      source: 'supabase',
    });

    const captured: string[] = [];
    const mockReq = {
      headers: { cookie: `${ORGANIZER_SESSION_COOKIE}=${issued.sessionToken}` },
    } as unknown as express.Request;
    const mockRes = {
      getHeader: () => (captured.length ? captured : undefined),
      setHeader: (_name: string, value: string | string[]) => {
        captured.length = 0;
        captured.push(...(Array.isArray(value) ? value : [value]));
      },
      status: () => mockRes,
      json: () => mockRes,
    } as unknown as express.Response;

    prodAuth.logout(mockReq, mockRes);

    const sessionClear = captured.find((c) => c.startsWith(`${ORGANIZER_SESSION_COOKIE}=;`)) ?? '';
    const csrfClear = captured.find((c) => c.startsWith(`${ORGANIZER_CSRF_COOKIE}=;`)) ?? '';

    expect(sessionClear).toContain('HttpOnly');
    expect(sessionClear).toContain('SameSite=Strict');
    expect(sessionClear).toContain('Path=/');
    expect(sessionClear).toContain('Max-Age=0');
    expect(sessionClear).toContain('Secure');

    expect(csrfClear).not.toContain('HttpOnly');
    expect(csrfClear).toContain('SameSite=Strict');
    expect(csrfClear).toContain('Path=/');
    expect(csrfClear).toContain('Max-Age=0');
    expect(csrfClear).toContain('Secure');
    expect(prodAuth.validateSession(issued.sessionToken).ok).toBe(false);
  });

  it('rejects state-changing requests when CSRF cookie mismatches server token even with valid header', async () => {
    const issued = issueTestSession();
    const res = await fetch(`${baseUrl}/protected-mutation`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${ORGANIZER_SESSION_COOKIE}=${issued.sessionToken}; ${ORGANIZER_CSRF_COOKIE}=mismatched-cookie-token`,
        [ORGANIZER_CSRF_HEADER]: issued.csrfToken,
      },
      body: JSON.stringify({ action: 'test' }),
    });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('CSRF_TOKEN_INVALID');
  });

  it('invalidates the server-side session and clears cookies on logout', async () => {
    const issued = issueTestSession();
    expect(store.size).toBe(1);

    const logoutRes = await fetch(`${baseUrl}/logout`, {
      method: 'POST',
      headers: { Cookie: `${ORGANIZER_SESSION_COOKIE}=${issued.sessionToken}` },
    });
    expect(logoutRes.status).toBe(200);
    expect(store.size).toBe(0);

    const setCookies = logoutRes.headers.getSetCookie();
    expect(setCookies.some((c) => c.startsWith(`${ORGANIZER_SESSION_COOKIE}=;`) && c.includes('Max-Age=0'))).toBe(true);
    expect(setCookies.some((c) => c.startsWith(`${ORGANIZER_CSRF_COOKIE}=;`) && c.includes('Max-Age=0'))).toBe(true);

    const reuseRes = await fetch(`${baseUrl}/protected`, {
      headers: { Cookie: `${ORGANIZER_SESSION_COOKIE}=${issued.sessionToken}` },
    });
    expect(reuseRes.status).toBe(401);
  });

  it('rotates session tokens and revokes previous token to prevent session fixation', () => {
    const first = issueTestSession();
    const second = auth.issueSession(
      {
        id: 'org-verified-001',
        email: 'organizer@example.com',
        name: 'Verified Organizer',
        role: 'owner',
        source: 'supabase',
      },
      { previousSessionToken: first.sessionToken },
    );

    expect(second.sessionToken).not.toBe(first.sessionToken);
    expect(auth.validateSession(first.sessionToken).ok).toBe(false);
    expect(auth.validateSession(second.sessionToken).ok).toBe(true);
  });

  it('rejects state-changing requests with missing or invalid CSRF token (403)', async () => {
    const issued = issueTestSession();

    const missingRes = await fetch(`${baseUrl}/protected-mutation`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${ORGANIZER_SESSION_COOKIE}=${issued.sessionToken}; ${ORGANIZER_CSRF_COOKIE}=${issued.csrfToken}`,
      },
      body: JSON.stringify({ action: 'test' }),
    });
    expect(missingRes.status).toBe(403);
    expect((await missingRes.json()).code).toBe('CSRF_TOKEN_MISSING');

    const invalidRes = await fetch(`${baseUrl}/protected-mutation`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${ORGANIZER_SESSION_COOKIE}=${issued.sessionToken}; ${ORGANIZER_CSRF_COOKIE}=${issued.csrfToken}`,
        [ORGANIZER_CSRF_HEADER]: 'wrong-csrf-token',
      },
      body: JSON.stringify({ action: 'test' }),
    });
    expect(invalidRes.status).toBe(403);
    expect((await invalidRes.json()).code).toBe('CSRF_TOKEN_INVALID');
  });

  it('rejects cross-origin state-changing requests even with a valid CSRF token (403)', async () => {
    const issued = issueTestSession();
    const res = await fetch(`${baseUrl}/protected-mutation`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
        Cookie: `${ORGANIZER_SESSION_COOKIE}=${issued.sessionToken}; ${ORGANIZER_CSRF_COOKIE}=${issued.csrfToken}`,
        [ORGANIZER_CSRF_HEADER]: issued.csrfToken,
      },
      body: JSON.stringify({ action: 'test' }),
    });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('CSRF_ORIGIN_INVALID');
  });

  it('allows state-changing requests with a valid CSRF token and matching Origin', async () => {
    const issued = issueTestSession();
    const res = await fetch(`${baseUrl}/protected-mutation`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Cookie: `${ORGANIZER_SESSION_COOKIE}=${issued.sessionToken}; ${ORGANIZER_CSRF_COOKIE}=${issued.csrfToken}`,
        [ORGANIZER_CSRF_HEADER]: issued.csrfToken,
      },
      body: JSON.stringify({ action: 'test' }),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(true);
  });

  it('prevents preview authentication in production and when Supabase is configured', () => {
    expect(isPreviewAuthAllowed({ NODE_ENV: 'production' }, false)).toBe(false);
    expect(isPreviewAuthAllowed({ NODE_ENV: 'production' }, true)).toBe(false);
    expect(isPreviewAuthAllowed({ NODE_ENV: 'development' }, true)).toBe(false);
    expect(isPreviewAuthAllowed({ NODE_ENV: 'development' }, false)).toBe(true);

    const prodAuth = createOrganizerAuthBoundary({
      store: new InMemoryOrganizerSessionStore(),
      now: () => currentTime,
      env: { NODE_ENV: 'production' },
      isSupabaseConfigured: false,
    });

    expect(() =>
      prodAuth.issueSession({
        id: 'preview-1',
        email: 'preview@example.com',
        name: 'Preview',
        role: 'owner',
        source: 'preview',
      }),
    ).toThrow(/Preview organizer authentication is disabled/);

    const supaConfiguredAuth = createOrganizerAuthBoundary({
      store: new InMemoryOrganizerSessionStore(),
      now: () => currentTime,
      env: { NODE_ENV: 'development' },
      isSupabaseConfigured: true,
    });

    expect(() =>
      supaConfiguredAuth.issueSession({
        id: 'preview-2',
        email: 'preview@example.com',
        name: 'Preview',
        role: 'owner',
        source: 'preview',
      }),
    ).toThrow(/Preview organizer authentication is disabled/);
  });
});

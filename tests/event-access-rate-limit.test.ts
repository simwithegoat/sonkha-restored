import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import http from 'http';
import { eventsRouter } from '../server/routes/events';
import { inMemoryStore, seedDefaultEventIfNeeded } from '../server/db';

/**
 * Access-code lookup rate limiting (GET /api/events/by-code/:code).
 *
 * The limiter allows 20 requests per minute per IP and lives at module level,
 * so this behaviour is tested in a dedicated file: vitest isolates each test
 * file's module registry, giving this suite its own fresh limiter instance
 * and keeping the by-code budget of event-creation.test.ts untouched.
 */

describe('Access-code lookup rate limiting (per IP)', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/events', eventsRouter);

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const address = server.address();
        if (address && typeof address !== 'string') {
          baseUrl = `http://127.0.0.1:${address.port}/api/events`;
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

  it('allows 20 lookups per minute and answers the 21st with 429', async () => {
    const statuses: number[] = [];
    let rateLimitedBody: { error?: string } | null = null;

    for (let i = 0; i < 21; i++) {
      const res = await fetch(`${baseUrl}/by-code/NOSUCH-0000`);
      statuses.push(res.status);
      if (res.status === 429) {
        rateLimitedBody = await res.json();
      }
    }

    // Requests 1..20 pass the limiter (they 404 on the unknown code)
    for (let i = 0; i < 20; i++) {
      expect(statuses[i]).toBe(404);
    }

    // Request 21 is throttled
    expect(statuses[20]).toBe(429);
    expect(rateLimitedBody?.error).toBe('Too many lookup requests. Please wait a minute.');
  });
});

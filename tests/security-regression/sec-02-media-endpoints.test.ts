import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

/**
 * SEC-02 (revision 2) — Media endpoint serving-safety regression tests.
 *
 * Why this file boots the REAL server: the `/api/media/:id` handler is defined
 * INLINE in server.ts (it is not an exported router), so the only honest way to
 * cover the actual endpoint is to run the real server process and speak HTTP to
 * it. Nothing is mocked and no application code is imported into the test
 * process. The child runs with NODE_ENV=production so the deterministic static
 * path is used instead of the Vite dev middleware.
 *
 * Security boundaries under test:
 *   - SEC-02.7: whatever bytes reach media storage, the media endpoints
 *     (`/api/media/:id` AND `/api/contributions/media/:id`) must never serve
 *     them back as executable markup (text/html, image/svg+xml, XHTML, XML).
 *   - SEC-02.8: the SVG placeholder interpolates `contributorName` — an
 *     UNTRUSTED, user-controlled string. It must never escape its <text>
 *     context (no markup injection / stored XSS), placeholder responses must
 *     never be text/html, and they must set X-Content-Type-Options: nosniff.
 *   - SEC-02.9: legitimate images served from `/api/media/:id` must use an
 *     allowlisted image content type and set X-Content-Type-Options: nosniff.
 *
 * EXPECTED TO FAIL against the vulnerable implementation (see README).
 *
 * Fixture notes:
 *   - The demo event is auto-seeded by server/db.ts at boot (fixed id below).
 *   - Guest sessions are created through the REAL /api/guest/join route and
 *     uploads go through the REAL upload-intent/confirm pipeline.
 *   - If remediation rejects hostile payloads at confirm (as SEC-02.1
 *     requires), these tests still pass: the media lookups then return 4xx and
 *     the "never executable" boundary holds trivially. Rejection assertions
 *     themselves live in sec-02-upload-xss.test.ts and are not weakened here.
 */

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(CURRENT_DIR, '../..');
// Seeded demo event id — see `seedDefaultEventIfNeeded()` in server/db.ts
const DEMO_EVENT_ID = 'e1a0b3c4-5d6e-7f8a-9b0c-1d2e3f4a5b6c';

const REAL_JPEG_DATA_URL =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==';
const HTML_PAYLOAD_DATA_URL =
  'data:text/html;base64,' + Buffer.from('<script>window.__xss_marker=1</script>').toString('base64');
// Breakout payload for the placeholder <text>…</text> context
const XSS_CONTRIBUTOR_NAME = '</text><script>window.__xss_marker=1</script><text>';
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

describe('SEC-02 (media endpoints): media and placeholders must never execute untrusted content', () => {
  let child: ChildProcess | undefined;
  let base = '';

  beforeAll(async () => {
    let lastError = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      const port = 40000 + Math.floor(Math.random() * 10000);
      base = `http://127.0.0.1:${port}`;
      const proc = spawn(path.join(REPO_ROOT, 'node_modules', '.bin', 'tsx'), ['server.ts'], {
        cwd: REPO_ROOT,
        env: { ...process.env, NODE_ENV: 'production', PORT: String(port) },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      child = proc;
      let stderr = '';
      proc.stderr?.on('data', (chunk) => {
        stderr += String(chunk);
      });
      const ready = await waitForServer(() => proc.exitCode !== null);
      if (ready) return;
      lastError = stderr.trim() || `server did not become ready on port ${port}`;
      proc.kill('SIGTERM');
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    throw new Error(`SEC-02 media endpoints: real server failed to start: ${lastError}`);
  }, 60000);

  afterAll(() => {
    child?.kill('SIGTERM');
  });

  async function waitForServer(exited: () => boolean, timeoutMs = 20000): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (exited()) return false;
      try {
        const res = await fetch(`${base}/api/events/${DEMO_EVENT_ID}`);
        if (res.ok) return true;
      } catch {
        /* not up yet */
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    return false;
  }

  /** Create a real guest session through the REAL /api/guest/join route. */
  async function joinGuest(displayName: string): Promise<string> {
    const res = await fetch(`${base}/api/guest/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: DEMO_EVENT_ID, displayName }),
    });
    expect(res.status, 'guest join must work through the real route').toBe(201);
    const body = await res.json();
    return body.token as string;
  }

  /** Real upload pipeline: upload-intent + confirm. Returns the confirm response. */
  async function contribute(
    token: string,
    key: string,
    contributorName: string,
    fileDataUrl: string | null
  ): Promise<{ contributionId: string; confirmStatus: number }> {
    const intent = await fetch(`${base}/api/contributions/upload-intent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: DEMO_EVENT_ID,
        token,
        idempotencyKey: key,
        contributorName,
        fileName: 'photo.jpg',
        mimeType: 'image/jpeg',
        byteSize: 631,
      }),
    });
    expect(intent.status).toBe(201);
    const { contributionId } = await intent.json();
    // Fixture note (Phase A.1): confirmation is now authorized — pass the same
    // guest token the fixture already holds. Assertion sets are unchanged.
    const confirm = await fetch(`${base}/api/contributions/${contributionId}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fileDataUrl ? { fileDataUrl, width: 1, height: 1, token } : { token }),
    });
    return { contributionId: contributionId as string, confirmStatus: confirm.status };
  }

  it('SEC-02.7: stored media must never be served back as executable markup', async () => {
    const token = await joinGuest('Markup Planter');
    // Plant an HTML payload through the real confirm route (today it accepts it;
    // after remediation confirm may reject it — either way the SERVE boundary
    // below must hold).
    const { contributionId, confirmStatus } = await contribute(
      token,
      'sec02-7-plant',
      'Planter',
      HTML_PAYLOAD_DATA_URL
    );
    expect(
      [200, 400, 413, 415],
      `SEC-02.7 fixture: unexpected confirm outcome ${confirmStatus}`
    ).toContain(confirmStatus);

    for (const route of [`/api/media/${contributionId}`, `/api/contributions/media/${contributionId}`]) {
      const res = await fetch(`${base}${route}`);
      if (res.status === 200) {
        const contentType = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
        expect(
          ALLOWED_IMAGE_TYPES,
          `SEC-02.7: ${route} must never serve attacker-planted bytes as "${contentType}" — executable markup content types (text/html, image/svg+xml, XHTML, XML) are forbidden`
        ).toContain(contentType);
        expect(
          res.headers.get('x-content-type-options'),
          `SEC-02.7: ${route} must set X-Content-Type-Options: nosniff`
        ).toBe('nosniff');
      } else {
        expect(
          [400, 401, 403, 404, 410, 415, 422],
          `SEC-02.7: ${route} must refuse the planted payload with a 4xx (got ${res.status})`
        ).toContain(res.status);
      }
    }
  });

  it('SEC-02.8: the SVG placeholder must not execute an untrusted contributorName as markup', async () => {
    // The untrusted contributorName enters through the guest DISPLAY NAME:
    // POST /api/guest/join takes displayName from the request body and the
    // token path propagates session.displayName as contributorName (the upload
    // body's contributorName is only used on the unauthenticated fallback
    // path — same untrusted-source class, both user-controlled).
    const token = await joinGuest(XSS_CONTRIBUTOR_NAME);
    // Real path to the placeholder: confirm WITHOUT file bytes -> accepted
    // contribution with no stored media. (If remediation rejects empty
    // confirms, the placeholder path becomes unreachable and the boundary
    // holds trivially; the body checks below then see a 4xx.)
    const { contributionId, confirmStatus } = await contribute(
      token,
      'sec02-8-placeholder',
      'ignored-body-name',
      null
    );
    expect(
      [200, 400, 415, 422],
      `SEC-02.8 fixture: unexpected confirm outcome ${confirmStatus}`
    ).toContain(confirmStatus);

    for (const route of [`/api/media/${contributionId}`, `/api/contributions/media/${contributionId}`]) {
      const res = await fetch(`${base}${route}`);
      expect([200, 404], `SEC-02.8: ${route} placeholder lookup (got ${res.status})`).toContain(res.status);
      if (res.status === 200) {
        const body = await res.text();
        expect(
          body.toLowerCase().includes('</text><script'),
          `SEC-02.8: ${route} must not contain the raw markup breakout from contributorName — the untrusted name must be escaped, sanitized or omitted so it can never execute as markup`
        ).toBe(false);
        expect(
          body.includes('window.__xss_marker=1</script>'),
          `SEC-02.8: ${route} must not reflect the raw script payload from contributorName`
        ).toBe(false);
        const contentType = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
        expect(contentType, `SEC-02.8: ${route} must never respond with text/html`).not.toBe('text/html');
        expect(
          res.headers.get('x-content-type-options'),
          `SEC-02.8: ${route} must set X-Content-Type-Options: nosniff`
        ).toBe('nosniff');
      }
    }
  });

  it('SEC-02.9: /api/media/:id must serve real images with an allowlisted content type and nosniff', async () => {
    const token = await joinGuest('Real Uploader');
    // A legitimate JPEG upload must keep working (forged-vs-valid distinction).
    const { contributionId, confirmStatus } = await contribute(
      token,
      'sec02-9-real-image',
      'Real Uploader',
      REAL_JPEG_DATA_URL
    );
    expect(confirmStatus, 'SEC-02.9 fixture: a legitimate JPEG confirm must succeed').toBe(200);

    const res = await fetch(`${base}/api/media/${contributionId}`);
    expect(res.status).toBe(200);
    const contentType = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    expect(
      ALLOWED_IMAGE_TYPES,
      `SEC-02.9: /api/media/:id must serve real images with an allowlisted content type (got "${contentType}")`
    ).toContain(contentType);
    expect(
      res.headers.get('x-content-type-options'),
      'SEC-02.9: /api/media/:id must set X-Content-Type-Options: nosniff'
    ).toBe('nosniff');
  });
});

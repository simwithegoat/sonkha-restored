import { describe, it, expect, afterEach, vi } from 'vitest';
import { api, ApiError } from '../src/services/api';
import { classifyUploadError } from '../src/services/dbQueue';

/**
 * SEC-06 (Phase A.3, Finding 4) — upload queue HTTP error classification.
 * ADDITIVE unit tests (client-side modules, no DOM required).
 *
 * Two layers under test:
 *   1. `api.*` methods throw structured `ApiError`s that PRESERVE the HTTP
 *      status and the server's machine-readable `code` (previously plain
 *      `Error`s lost the status and the queue guessed from message text).
 *   2. `classifyUploadError` maps status/code to the queue's lifecycle states:
 *      terminal errors (401/403/4xx bad payloads/quota) never re-enter the
 *      drain loop; genuinely transient failures (network, 408, 429 capacity/
 *      rate, 5xx, 409 reservation recovery) stay retryable.
 *
 * Note (honesty): full IndexedDB queue integration is browser-only and is not
 * executed here; the classification table IS the queue-outcome decision used
 * by processItem's catch path (see src/services/dbQueue.ts).
 */

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

function mockResponse(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  }));
}

const INTENT_PAYLOAD = {
  eventId: 'e1a0b3c4-5d6e-7f8a-9b0c-1d2e3f4a5b6c',
  token: 'guest-token',
  idempotencyKey: 'key-1',
  fileName: 'photo.jpg',
  mimeType: 'image/jpeg',
  byteSize: 631,
};

describe('Finding 4: API errors preserve HTTP status codes', () => {
  const statuses = [400, 401, 403, 404, 409, 413, 415, 429, 500, 503];
  for (const status of statuses) {
    it(`createUploadIntent throws ApiError with status ${status}`, async () => {
      globalThis.fetch = mockResponse(status, { error: `synthetic ${status}`, code: 'SYNTHETIC' });
      const err = await api.createUploadIntent(INTENT_PAYLOAD).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(ApiError);
      const apiErr = err as ApiError;
      expect(apiErr.status).toBe(status);
      expect(apiErr.code).toBe('SYNTHETIC');
      expect(apiErr.message).toBe(`synthetic ${status}`);
    });
  }

  it('confirmUpload throws ApiError with status 409 and the server code', async () => {
    globalThis.fetch = mockResponse(409, { error: 'This contribution can no longer be confirmed.', code: 'CONTRIBUTION_NOT_CONFIRMABLE' });
    const err = await api.confirmUpload('c-1', 'data:image/jpeg;base64,AAAA', 1, 1, 't').then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(409);
    expect((err as ApiError).code).toBe('CONTRIBUTION_NOT_CONFIRMABLE');
  });

  it('non-JSON error bodies still carry the status with a fallback message', async () => {
    globalThis.fetch = vi.fn(async () => new Response('gateway exploded', { status: 502 }));
    const err = await api.createUploadIntent(INTENT_PAYLOAD).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(502);
    expect((err as ApiError).message).toBe('Upload intent rejected');
    expect((err as ApiError).code).toBeUndefined();
  });
});

describe('Finding 4: queue outcome classification', () => {
  it('classifies every relevant HTTP status to the correct queue outcome', () => {
    const table: Array<[number, string | undefined, 'failed_terminal' | 'failed_retryable' | 'waiting_for_connection', string]> = [
      // status, code, expected outcome, why
      [400, undefined, 'failed_terminal', 'validation failure will never succeed'],
      [401, undefined, 'failed_terminal', 'needs re-join, not retries'],
      [403, undefined, 'failed_terminal', 'permission failure will never succeed'],
      [404, undefined, 'failed_terminal', 'resource gone'],
      [409, undefined, 'failed_retryable', 'reservation released — A.2 fresh-reservation recovery on retry'],
      [408, undefined, 'failed_retryable', 'request timeout is transient'],
      [413, undefined, 'failed_terminal', 'payload too large will never succeed'],
      [415, undefined, 'failed_terminal', 'unsupported media will never succeed'],
      [429, 'GUEST_LIMIT_REACHED', 'failed_terminal', 'quota requires user action (remove a photo)'],
      [429, 'ALBUM_CAPACITY_EXHAUSTED', 'failed_retryable', 'capacity frees up later'],
      [429, 'RATE_LIMITED', 'failed_retryable', 'throttling is transient'],
      [429, undefined, 'failed_retryable', 'unknown throttle is conservatively transient'],
      [500, undefined, 'failed_retryable', 'server errors are transient'],
      [503, undefined, 'failed_retryable', 'server errors are transient'],
    ];
    for (const [status, code, outcome, why] of table) {
      const result = classifyUploadError(new ApiError('x', status, code));
      expect(result.outcome, `status ${status} (${code ?? 'no code'}): ${why}`).toBe(outcome);
    }
  });

  it('classifies network failures as waiting_for_connection (transient)', () => {
    expect(classifyUploadError(new TypeError('Failed to fetch')).outcome).toBe('waiting_for_connection');
    expect(classifyUploadError(new Error('NetworkError when attempting to fetch resource.')).outcome).toBe('waiting_for_connection');
    expect(classifyUploadError(new Error('Network request failed')).outcome).toBe('waiting_for_connection');
  });

  it('unknown non-HTTP throws stay retryable (conservative, never silent data loss)', () => {
    expect(classifyUploadError(new Error('something odd happened')).outcome).toBe('failed_retryable');
    expect(classifyUploadError('a string throw').outcome).toBe('failed_retryable');
    expect(classifyUploadError(undefined).outcome).toBe('failed_retryable');
  });

  it('plain errors carrying a status property are classified by status too', () => {
    // Back-compat: legacy errors that set .status manually
    const legacy = Object.assign(new Error('limit reached'), { status: 429 });
    expect(classifyUploadError(legacy).outcome).toBe('failed_retryable');
    const legacyQuota = Object.assign(new Error('limit reached'), { status: 429, code: 'GUEST_LIMIT_REACHED' });
    expect(classifyUploadError(legacyQuota).outcome).toBe('failed_terminal');
  });

  it('terminal outcomes map exactly to the queue states used by processItem', () => {
    // The classifier's output values are the lifecycle states processItem
    // assigns to item.status — pin them so drift is caught.
    const outcomes = [
      classifyUploadError(new ApiError('x', 401)).outcome,
      classifyUploadError(new ApiError('x', 409)).outcome,
      classifyUploadError(new TypeError('Failed to fetch')).outcome,
    ];
    for (const outcome of outcomes) {
      expect(['failed_terminal', 'failed_retryable', 'waiting_for_connection']).toContain(outcome);
    }
    expect(outcomes).toEqual(['failed_terminal', 'failed_retryable', 'waiting_for_connection']);
  });
});

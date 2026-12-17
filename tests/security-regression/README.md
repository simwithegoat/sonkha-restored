# Security Regression Test Package 01 (SEC-01 / SEC-02 / SEC-03)

Failing regression suite for the confirmed vulnerabilities SEC-01 (role
spoofing), SEC-02 (upload MIME spoofing / stored XSS) and SEC-03
(unauthenticated event mutations). It defines the security boundary to
implement against — **the tests fail against the current vulnerable code on
purpose**. Nothing here claims any vulnerability is fixed.

## Files

| File | Coverage |
|---|---|
| `sec-01-role-spoofing.test.ts` | Body role/identity claims, unauthorized removal, quota bypass |
| `sec-02-upload-xss.test.ts` | HTML/SVG rejection, magic-byte signatures, oversize rejection, safe media responses |
| `sec-03-unauth-mutations.test.ts` | Auth boundary on create/patch/status/extend/managers |

## How to run

```bash
npm install                 # or: bun install
npx vitest run tests/security-regression    # this package only
npm test                                    # full suite (includes this package)
```

## Expected results against the CURRENT (vulnerable) implementation

| Test | Expected (secure) result | Currently |
|---|---|---|
| SEC-01.1 spoofed organizer role | 401/403, or treated strictly as guest | **FAILS** (attributed as owner) |
| SEC-01.2 forged body guestSessionId | 401/403, or no binding to forged id | **FAILS** (binds forged id) |
| SEC-01.2b stolen session id (no token) | not attributed to victim | **FAILS** (hijacks victim session) |
| SEC-01.3 spoofed-role removal | 401/403, contribution intact | **FAILS** (deletes photo) |
| SEC-01.3b other guest's token removal | 403 | passes (regression guard) |
| SEC-01.3c body-only session id removal | 401/403 | passes (regression guard — remove already ignores body session ids) |
| SEC-01.4 quota via forged role | 401/403/429, quota intact | **FAILS** (quota bypassed) |
| SEC-02.1 HTML payload at confirm | 400/415, never accepted | **FAILS** (accepted) |
| SEC-02.2 SVG payload at confirm | 400/415, never accepted | **FAILS** (accepted) |
| SEC-02.3 wrong signature, allowed MIME | 400/415 | **FAILS** (accepted) |
| SEC-02.4 oversized payload | 400/413/415 | **FAILS** (accepted) |
| SEC-02.5 media content-type allowlist | image/* | passes (regression guard) |
| SEC-02.6 media `nosniff` header | `X-Content-Type-Options: nosniff` | **FAILS** (header missing) |
| SEC-03.1 unauthenticated create | 401/403, no store write | **FAILS** (201) |
| SEC-03.2 unauthenticated PATCH | 401/403, unchanged event | **FAILS** (200) |
| SEC-03.3 unauthenticated status change | 401/403, state unchanged | **FAILS** (200) |
| SEC-03.4 unauthenticated extend | 401/403, expiry unchanged | **FAILS** (200) |
| SEC-03.5 unauthenticated manager add | 401/403, no record | **FAILS** (201) |

The full suite is therefore **expected to be red** until the vulnerabilities
are remediated. Three tests pass today (SEC-01.3b, SEC-01.3c, SEC-02.5) and act
as regression guards.

## Boundary style (no assumed auth implementation)

Where the future authentication mechanism is unknown, assertions accept either
**outright rejection (401/403)** or **safe degradation** (request processed
strictly as an unprivileged guest). Tests use the real Express routers, real
`createGuestSession` and the real store — vulnerable behavior is never mocked
away. All fixtures are deterministic; no Supabase or external services are
contacted (tests run in the in-memory mode of `server/db.ts`).

## Still needed once authentication exists (NOT in this package)

- Positive authorization: owner-only mutation, manager `can_*` flag matrix
  (13 flags), cross-user 403s, host-vs-guest distinction.
- Authenticated media/ZIP/log access for private events; signed URL expiry.
- Authenticated upload-intent/confirm flows and their quota interactions.
- SEC-05 (access-code leakage via `GET /api/events`) — separate package.
- If remediation adds authorization to `POST /:id/confirm`, update the SEC-02
  fixtures to carry a valid guest token — do NOT weaken the payload-rejection
  assertions.

## Existing tests updated alongside this package

In `tests/event-creation.test.ts`, two characterization tests that pinned
insecure identity-overwrite behavior (unauthenticated create overwriting an
event by client-supplied id / duplicate access code) directly contradicted
SEC-03 and were rewritten to assert the SEC-03 boundary (they now fail until
remediated). The `openingMode` characterization test documents a functional
defect outside this package's security requirements and is unchanged.

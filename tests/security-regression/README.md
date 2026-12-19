# SONKHA — Security Regression Test Package 01 (revision 2)

Failing regression suite pinning the **SEC-01 / SEC-02 / SEC-03** security
boundaries. Antigravity implements the fixes; these tests turn green exactly
when the boundary is enforced. **No vulnerability is remediated here and none
is claimed fixed.** This revision corrects false-pass conditions and coverage
gaps found by an independent read-only audit of revision 1 (commit `249cef6`,
kept intact on branch `arena/security-regression-tests-01`).

## Files and expected results against the current (vulnerable) code

| File | Test | Boundary (expected result) | Today |
|---|---|---|---|
| `sec-01-role-spoofing.test.ts` | SEC-01.1 body roles never grant privileges | 401/403, or 2xx with guest-attributed **store** record | 🔴 FAIL |
| | SEC-01.2 fabricated body-only `guestSessionId` | **strict 401/403**, no store write, no forged binding | 🔴 FAIL |
| | SEC-01.2b victim body-only `guestSessionId` (hijack) | **strict 401/403**, nothing attached to victim | 🔴 FAIL |
| | SEC-01.2c *(guard)* real token still binds own session | 2xx bound to own session | 🟢 PASS |
| | SEC-01.3 spoofed-role removal | 401/403, state unchanged | 🔴 FAIL |
| | SEC-01.3b *(guard)* other guest’s token cannot remove | 401/403 | 🟢 PASS |
| | SEC-01.3c *(guard)* body-only session id cannot remove | 401/403 | 🟢 PASS |
| | SEC-01.3d *(guard)* author’s real token removes own photo | 200, state `deleted` | 🟢 PASS |
| | SEC-01.4 quota via forged role fields | 401/403 or 429 `GUEST_LIMIT_REACHED`, never 2xx | 🔴 FAIL |
| `sec-02-upload-xss.test.ts` | SEC-02.1 HTML at confirm | 400/415, not accepted, **not stored** | 🔴 FAIL |
| | SEC-02.2 SVG at confirm | 400/415, not accepted, not stored | 🔴 FAIL |
| | SEC-02.3 signature mismatch at confirm | 400/415, not accepted, not stored | 🔴 FAIL |
| | SEC-02.4 oversized payload at confirm | 400/413/415, not accepted, not stored | 🔴 FAIL |
| | SEC-02.5 *(guard)* real image served with allowlisted type | allowlisted `image/*` | 🟢 PASS |
| | SEC-02.6 media responses set `nosniff` | header `nosniff` | 🔴 FAIL |
| `sec-02-media-endpoints.test.ts` | SEC-02.7 stored media never served as executable markup (both `/api/media/:id` and `/api/contributions/media/:id`) | 4xx, or 200 with allowlisted image type + `nosniff` | 🔴 FAIL |
| | SEC-02.8 SVG placeholder must not execute untrusted `contributorName` (injected via guest displayName — the real source path) | no raw `</text><script` breakout in any 200 body; never `text/html`; `nosniff` | 🔴 FAIL |
| | SEC-02.9 `/api/media/:id` real image: allowlisted type + `nosniff` | 200, allowlisted `image/*`, `nosniff` | 🔴 FAIL |
| `sec-03-unauth-mutations.test.ts` | SEC-03.1 … SEC-03.5 (create/patch/status/extend/managers) | 401/403, store unchanged | 🔴 FAIL |
| | SEC-03.6 unauth creation with client-supplied id must not overwrite | 401/403, seeded event intact | 🔴 FAIL |
| | SEC-03.7 unauth creation with custom access code must not hijack mapping | 401/403, mapping intact | 🔴 FAIL |
| `tests/event-creation.test.ts` | 20 characterization tests (incl. `openingMode`) | current behaviour | 🟢 PASS |
| | 2 deferred `it.skip` placeholders (dup-id / dup-code collision semantics, authenticated phase) | n/a | ⏭ skipped |

Expected totals: **117 tests — 20 fail, 95 pass, 2 skip** (the 5 guards listed
above make up part of the passes). After SEC-01/02/03 remediation everything
must be green and the two skipped placeholders must be implemented in the
authenticated phase.

## Current results — MEASURED (Task 15 OTP record isolation, 2026-12-19)

The "Expected totals" paragraph above is **historical** (written at revision 2,
before any remediation) and no longer matches the suite. Counts below were
**actually run** on branch `arena/phase-a3-security-remediation` with
`npx vitest run tests/security-regression/` and `npm test` — they are measured
numbers, not carried over from earlier reports:

| Scope | Fail | Pass | Skip | Total | Command / exit |
|---|---|---|---|---|---|
| Focused `tests/security-regression/` | 7 | 104 | 0 | 111 | `npx vitest run tests/security-regression/` |
| Full suite | 7 | 211 | 2 | 220 | `npm test` |
| `npm run lint` / `npx tsc --noEmit` | — | — | — | — | exit 0 |
| `npm run build` | — | — | — | — | exit 0 |

Suite growth since revision 2 (all additive): `sec-01b-identity-gaps.test.ts`
(9, Phase A), `sec-04-phase-a1-upload-security.test.ts` (18, Phase A.1),
`sec-05-phase-a2-reservation-hardening.test.ts` (17, Phase A.2),
`sec-06-phase-a3-remediation.test.ts` (17, Phase A.3),
`sec-07-rt1-rt3-remediation.test.ts` (11, Phase A.3 follow-up),
`sec-08-ta3-ta4-identity-otp-binding.test.ts` (11, Task 13),
`sec-09-otp-record-isolation.test.ts` (9, Task 15), plus
`tests/upload-queue-error-classification.test.ts` (11, Phase A.3). The
original 117-test body is unchanged apart from **fixture migrations
prescribed by this package's own fixture note** (sec-02-upload-xss.test.ts:
"if remediation adds authorization to /:id/confirm, add a valid guest token
to the fixtures below — the payload-rejection contract is unchanged"):
sec-02-upload-xss, sec-02-media-endpoints, sec-01-role-spoofing and sec-01b
confirm fixtures now carry the reserving guest's real token. **No assertion
was deleted, skipped or weakened.** Task 15 made one semantic update to an
existing test, mandated by its own acceptance criteria: sec-07 scenario 3
previously drove its five wrong attempts through a **foreign** session and
asserted the victim's code died — that encoded the Task 14 F-1 vulnerability
as a property. It now uses the **requester's own** session (preserving the
five-failure brute-force destruction guarantee verbatim), and the foreign /
unauthenticated isolation properties are asserted in sec-09 T-15.1/T-15.2.
sec-08 T-4.3/T-4.5 were updated to the Task 15 per-session record key with
explicit `attempts`/`uses` assertions ("no burn" is now demonstrated for both
counters).

Status flips vs the table above (boundary held): SEC-02.1–2.4 (hostile
payloads rejected at confirmation — magic-byte validation, Phase A.1),
SEC-02.7 (hostile plant blocked at confirm, Phase A.1), **SEC-02.8 (static
fallback SVG — genuinely fixed at the serve layer, Phase A.3)**, **SEC-02.6
and SEC-02.9 (nosniff on all media responses + content-derived allowlisted
types, Phase A.3)**. Still red: **SEC-03.1–3.7 only** (organizer
authentication — Phase B, not started).

## What revision 2 changed (audit findings)

1. **SEC-01.2 / SEC-01.2b are now STRICT**: unauthenticated requests carrying a
   fabricated or victim body-only `guestSessionId` must return 401/403. The
   revision-1 "safe degradation" branch (2xx with the forged id dropped) was a
   false pass and is gone. A 2xx with an undefined session id can never pass.
2. **Forged-vs-valid distinction preserved**: guards SEC-01.2c and SEC-01.3d
   prove the real token flow (secret issued by `createGuestSession`, validated
   via `tokenHash`) keeps working — tightening the boundary must not break
   legitimate guests.
3. **`tests/event-creation.test.ts` contradiction resolved**: the rewritten
   SEC-03 tests moved into `sec-03-unauth-mutations.test.ts` (SEC-03.6/3.7,
   strengthened with seeded-state non-overwrite checks). The file is again a
   uniform characterization suite (with an explicit security note in its
   header). Duplicate-id / duplicate-access-code **collision semantics** need
   authenticated creation to test honestly, so they are preserved as two
   `it.skip` placeholders for a later authenticated phase. No authentication
   mechanism was invented and nothing was faked; SEC-03 is not weakened.
4. **SEC-02 media coverage added** (`sec-02-media-endpoints.test.ts`): the
   separate inline `/api/media/:id` endpoint (server.ts) is covered by booting
   the REAL server process (`NODE_ENV=production`, ephemeral port) and using
   the real `/api/guest/join` + upload pipeline over HTTP; the SVG-placeholder
   path with untrusted `contributorName` (both placeholder copies) is tested
   for markup-injection breakout; `nosniff` checked on all media responses.
5. **False-pass review applied throughout**: privilege outcomes asserted on the
   store (not just response bodies); 2xx branches require the stored record to
   exist; rejected uploads must not land in `mediaStorage`; rejected creations
   must not change seeded state; SEC-01.4's former 2xx allowance removed.

## Boundary style

- Identity-forgery tests (body-only session claims) are **strictly** 401/403.
- Role-spoofing tests accept either rejection (401/403) or true safe
  degradation verified at store level (attributed as guest, no stolen identity).
- Media-validation rejections accept `{400, 415}`; size limits `{400, 413, 415}`.
- "Must never serve executable" accepts 4xx OR a 200 with allowlisted image
  type — implementations may reject at confirm, re-type, or serve as
  attachment; the tests prescribe none of these.

## How to run

```bash
git checkout arena/security-regression-tests-01-r2   # or apply the patch/bundle
npm install                  # Node 22+; use `bun install` if npm hits ERESOLVE (vite)
npx vitest run tests/security-regression   # package only: expect 20 fail / 5 pass
npm test                                   # full suite: expect 20 fail / 95 pass / 2 skip
```

Notes:
- `/api/events/by-code` is rate-limited (20/min per IP per test file).
- `sec-02-media-endpoints.test.ts` spawns `server.ts` via `node_modules/.bin/tsx`
  with `NODE_ENV=production` (no Vite, no external services, no Supabase — the
  server runs in-memory). First boot budget: 20 s.
- Post-remediation fixtures: if confirm gains required authentication, add a
  valid guest token to the fixtures — do not weaken rejection assertions.

## Still required later (authenticated-authorization phase)

RBAC with real tokens (owner/manager scopes), token lifecycle (expiry,
audience, revocation), cross-tenant isolation (event A organizer cannot act on
event B), authenticated quota tests, `simulateOutcome` organizer enforcement
(SEC-04), and the two deferred duplicate-id/code collision tests in
`tests/event-creation.test.ts`.

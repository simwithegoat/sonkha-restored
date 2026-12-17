# Sonkha — Gather every moment

> **Brand Promise:** *The photographer documents the event. Sonkha documents what everyone else experienced.*

Sonkha is a production-oriented, mobile-first event photo-sharing web application and Progressive Web App (PWA). It allows people attending weddings, graduations, conferences, birthdays, and other social gatherings to collectively contribute photos to one shared album without being forced to create accounts or install native applications.

---

## 1. Core Architecture & Features Implemented

### Phase 1 — Foundation & Security
- **Identity & Sessions**: Event-bound, cryptographically secure unguessable guest session tokens (`crypto.randomBytes(32)`), with SHA-256 token hashing on the server.
- **Cross-Event Isolation**: Strict server checks prevent access tokens for one event from leaking into another event or private albums.
- **Database Architecture**: PostgreSQL migrations located in `supabase/migrations/20261011000000_sonkha_schema.sql` covering profiles, events, memberships, granular manager permissions, guest sessions, contributions, media objects, capacity purchases, payment transactions, and activity logs.
- **Row Level Security (RLS)**: Enforced across all tables, accompanied by private storage bucket security policies (`supabase/storage_setup.sql`).
- **Resilient Fallback**: Out-of-the-box local transactional engine enables seamless immediate execution and automated test runs, transitioning to Supabase PostgreSQL when credentials are provided in `.env`.

### Phase 2 — Guest Experience & Camera
- **Zero-Friction Entry**: QR code, human-readable alphanumeric event codes (e.g., `SONKHA-2026`), and device-remembered recent events.
- **Optional Phone Verification**: Phone numbers are hashed server-side for privacy and never exposed to other guests; unverified participation remains fully supported with honest recovery limitations.
- **Sonkha Camera**: Custom mobile camera interface with live viewfinder stream (`getUserMedia`), shutter button with visual burst, front/back camera switch, gallery picker shortcut, live slot counters, and automatic fallback to `<input type="file" capture="environment">` if camera permissions are blocked.
- **IndexedDB Upload Queue (`src/services/dbQueue.ts`)**: Resilient local retry queue with distinct states (`local`, `uploading`, `waiting_for_connection`, `failed_retryable`, `accepted`, `deleted`).
- **No False Acceptance**: Photos are marked accepted **only** after server confirmation.
- **My Contributions**: Active slot counters (e.g. 17 accepted + 3 pending = 20/20), Retry All actions, and "Remove Photo" actions that release the contribution slot.

### Phase 3 — Live Album & Downloads
- **Responsive Masonry Grid**: Mobile-first photo layout that preserves original image aspect ratios.
- **Live Updates**: Non-intrusive "X new moments" badge lets users view incoming photos without rearranging scroll positions.
- **Lightbox Viewer**: Fullscreen navigation, individual high-resolution downloads (always free for guests), and native share sheet integration.
- **Multi-Photo Selection**: Batch photo downloads.
- **Completed Events**: Concluded events preserve full album browsing and downloads while closing new uploads.

### Phase 4 — Owner & Manager Area
- **Dashboard**: Live accepted photos vs capacity, contributor counters, days remaining, and real-time threshold warnings (70%, 85%, 95%).
- **Event Lifecycle**: Open Event Now, Conclude Event, and Reopen Event (preserving existing photos and expiry dates).
- **Album Duration & Extensions**: Configurable duration (30, 90, 180 days) with extend actions and 30-day grace period tracking.
- **Granular Manager Permissions**: 13 granular permission flags assigned per co-organizer.
- **Full Album ZIP Download**: Server-side streaming ZIP archive (`/api/album/:eventId/download-zip`) to prevent browser memory exhaustion on large albums.
- **Auditable Activity Log**: Server-confirmed trail of actions (open, conclude, reopen, extend, capacity purchase, moderator removals).

### Phase 5 — Capacity & Zambian Mobile Money Commerce
- **Capacity Rules**: Hard capacity (e.g., 5,000 photos) with emergency overflow buffer (500 photos).
- **Zambian Mobile Money Adapter**: Ready for MTN MoMo and Airtel Money collections with capacity packs (K40 for +200, K75 for +500, K130 for +1,000, K250 for +2,500).
- **Idempotent Callbacks**: Server-side protection against duplicate payment callbacks to prevent double capacity credits.
- **Honest Test Mode**: Clear sandbox label and test harness when live credentials are not present.

---

## 2. Automated Test Suite (22 Verified Scenarios)

The test suite in `tests/business-rules.test.ts` executes via `npm test` (`vitest run`):

1. A guest can join without an account.
2. Optional verification does not block guest participation.
3. Cross-event access is prevented between private albums.
4. Recognized guest sessions resume seamlessly on the same device.
5. Unverified guest recovery limitations are handled honestly.
6. A photo is never reported as accepted prior to server confirmation.
7. Upload retries with the same idempotency key do not duplicate contributions.
8. Total contributions cannot exceed hard capacity + emergency overflow buffer.
9. Pending uploads reserve slots against per-guest limits (17 accepted + 3 pending = 20/20).
10. Removing an accepted photo releases the contribution slot immediately.
11. Lowering guest limits preserves existing photos without deleting them.
12. Reaching a guest limit does not block album viewing or downloads.
13. Completing an event closes new uploads without expiring the album.
14. Reopening an event preserves accepted photos, settings, and original expiry date.
15. A manager cannot execute unassigned capabilities.
16. Capacity purchase policy respects configured organizer permissions.
17. Capacity is granted only after verified payment success.
18. Duplicate payment callbacks cannot grant capacity twice (Idempotency).
19. Expiry and deletion follow the configured 30-day grace-period policy.
20. Full-album ZIP archive is streamed server-side.
21. Private media is protected against client URL tampering.
22. System detects configuration state honestly without fake success.

---

## 3. Environment Configuration (`.env.example`)

To connect to a live Supabase instance and payment provider, copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Set the following variables:
- `SUPABASE_URL`: Supabase project URL (`https://<project-ref>.supabase.co`)
- `SUPABASE_ANON_KEY`: Public anon key for client operations
- `SUPABASE_SERVICE_ROLE_KEY`: Service role secret (server-side only)
- `SUPABASE_STORAGE_BUCKET`: Storage bucket name (`sonkha-media`)
- `PAYMENT_GATEWAY_ENV`: `sandbox` or `production`
- `PAYMENT_PROVIDER_API_KEY`: API key for mobile money aggregator (MTN MoMo, Airtel Money)

---

## 4. Commands

- **Development server**: `npm run dev` (starts full-stack server on port 3000)
- **Run automated test suite**: `npm test`
- **Lint & type-check**: `npm run lint`
- **Build production assets**: `npm run build`
- **Start production server**: `npm start`

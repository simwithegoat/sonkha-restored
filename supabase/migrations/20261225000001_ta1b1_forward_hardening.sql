-- ============================================================================
-- SONKHA -- TA-1b.1 FORWARD MIGRATION (Phase B hardening + additive schema)
-- Brand: Sonkha - Gather every moment
-- File: supabase/migrations/20261225000001_ta1b1_forward_hardening.sql
-- Base commit: 47983f8 (origin/main at authoring time)
-- Runs immediately AFTER 20261225000000_ta1b1_baseline.sql, same transaction
-- discipline (BEGIN/COMMIT), against SONKHA-STAGING (empty) at apply time.
--
-- Authority: Phase B Decision Register D1-D10 (CEO, 2026-12-23) and the
-- Phase B.1 Assessment Deliverable D.2 items 1-7. This file implements:
--   D5     events.visibility default 'public' -> 'private'
--   D.2.1  guest_recoveries redesign (security-blocking prerequisite):
--          requesting_session_id + uses + UNIQUE(event_id,
--          phone_number_hash, requesting_session_id). Without this, the
--          Task 15 per-requester OTP isolation (F-1) and 4-use cap (F-2)
--          cannot be hosted by Postgres and would silently regress.
--   D.2.2  recovery_attempts table (Task 15 caller-lockout layer)
--   D.2.3  guest_sessions.expires_at (D3: 30d absolute; 7d idle is enforced
--          against last_active_at by application logic, B.4)
--   D.2.4  organizer_sessions table (D6: 12h absolute / 2h idle; durable
--          store behind TA-1a's OrganizerSessionStore interface, used by B.2+)
--   D.2.5  rate_limits table (D9 single-vendor Postgres counters, B.6)
--   D.2.6/D4 hardening package: remove permissive public-read policies,
--          REVOKE EXECUTE on all SECURITY DEFINER functions from PUBLIC /
--          anon / authenticated (service_role only), and lock table
--          privileges to service_role (closes the staging ensure_rls
--          default-grant exposure found in Task 24).
--
-- SCOPE WARNING: STAGING BOOTSTRAP ONLY. Several statements assume empty
-- tables (e.g. SET NOT NULL on guest_recoveries.requesting_session_id).
-- Production application requires a separate backfill plan; see
-- supabase/TA1B1_MAPPING_AND_ROLLBACK.md before any production use.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- F1 (D5): Default event visibility becomes 'private'
-- Existing rows are untouched (none exist on staging). Public exposure is
-- henceforth an explicit organizer action (app-side enforcement lands B.3).
-- ----------------------------------------------------------------------------
ALTER TABLE public.events
  ALTER COLUMN visibility SET DEFAULT 'private';

COMMENT ON COLUMN public.events.visibility IS
  'TA-1b.1/D5: default is private. Public visibility must be set explicitly by an organizer.';

-- ----------------------------------------------------------------------------
-- F2 (D.2.1): guest_recoveries redesign -- per-requester isolation + use cap
-- New model: one live record per (event_id, phone_number_hash,
-- requesting_session_id). The B.4 RPC will SELECT ... FOR UPDATE that row,
-- increment attempts_count on wrong code (delete row at 5, destroying only
-- the owner's record), and atomically increment uses on correct code with
-- the 4-use cap enforced here by CHECK as a backstop.
-- consumed_at is RETAINED for deployed parity but is advisory only; the
-- uses counter + expires_at are authoritative from TA-1b.1 onward.
-- ----------------------------------------------------------------------------
ALTER TABLE public.guest_recoveries
  ADD COLUMN requesting_session_id UUID,
  ADD COLUMN uses INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.guest_recoveries
  ADD CONSTRAINT guest_recoveries_uses_within_cap
    CHECK (uses >= 0 AND uses <= 4),
  ADD CONSTRAINT guest_recoveries_attempts_non_negative
    CHECK (attempts_count >= 0);

-- STAGING-EMPTY ASSUMPTION: no rows exist, so NOT NULL + FK apply cleanly.
-- PRODUCTION WARNING: apply only after backfilling a requesting session per
-- live row (see mapping doc rollback/production notes).
ALTER TABLE public.guest_recoveries
  ALTER COLUMN requesting_session_id SET NOT NULL;

ALTER TABLE public.guest_recoveries
  ADD CONSTRAINT guest_recoveries_requesting_session_fk
    FOREIGN KEY (requesting_session_id)
    REFERENCES public.guest_sessions(id) ON DELETE CASCADE;

ALTER TABLE public.guest_recoveries
  ADD CONSTRAINT guest_recoveries_event_phone_session_key
    UNIQUE (event_id, phone_number_hash, requesting_session_id);

CREATE INDEX IF NOT EXISTS idx_guest_recoveries_expires
  ON public.guest_recoveries(expires_at);

COMMENT ON COLUMN public.guest_recoveries.requesting_session_id IS
  'TA-1b.1/D.2.1: guest session that requested this OTP. UNIQUE scope with event_id + phone_number_hash gives per-requester record isolation (Task 15 F-1).';
COMMENT ON COLUMN public.guest_recoveries.uses IS
  'TA-1b.1/D.2.1: successful-use counter, hard-capped at 4 by CHECK. Supersedes consumed_at semantics.';
COMMENT ON COLUMN public.guest_recoveries.consumed_at IS
  'ADVISORY ONLY since TA-1b.1: retained for deployed parity. Authoritative state is uses + expires_at under the B.4 RPC. Writers must not rely on this column.';

-- ----------------------------------------------------------------------------
-- F3 (D.2.3 / D3): guest_sessions absolute expiry
-- D3 policy: absolute lifetime = min(event album expiry, 30 days); idle = 7
-- days against last_active_at. This migration adds the absolute-expiry
-- column only; both enforcements are written by B.4. Column is NULLABLE
-- until B.4 populates it on every insert, then a follow-up sets NOT NULL.
-- ----------------------------------------------------------------------------
ALTER TABLE public.guest_sessions
  ADD COLUMN expires_at TIMESTAMPTZ;

COMMENT ON COLUMN public.guest_sessions.expires_at IS
  'TA-1b.1/D.2.3 + D3: absolute guest-session expiry (min(album expiry, created_at + 30d)). Nullable until B.4 writer lands; idle expiry uses last_active_at + 7d.';

CREATE INDEX IF NOT EXISTS idx_guest_sessions_expires
  ON public.guest_sessions(expires_at);

-- ----------------------------------------------------------------------------
-- F4 (D.2.2): recovery_attempts -- Task 15 caller-lockout layer
-- Keyed (phone_number_hash, event_id, caller_key). caller_key is a
-- server-side hash of the caller discriminator (e.g. IP/identity) -- never
-- a raw IP or raw identifier. TTL is carried by expires_at for GC sweeps.
-- ----------------------------------------------------------------------------
CREATE TABLE public.recovery_attempts (
  phone_number_hash VARCHAR(128) NOT NULL,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  caller_key VARCHAR(128) NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now()),
  expires_at TIMESTAMPTZ NOT NULL,
  blocked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now()),
  PRIMARY KEY (phone_number_hash, event_id, caller_key)
);

DROP TRIGGER IF EXISTS trg_recovery_attempts_updated_at ON public.recovery_attempts;
CREATE TRIGGER trg_recovery_attempts_updated_at
  BEFORE UPDATE ON public.recovery_attempts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_recovery_attempts_expires
  ON public.recovery_attempts(expires_at);

COMMENT ON TABLE public.recovery_attempts IS
  'TA-1b.1/D.2.2: per-caller recovery lockout counters (Task 15). Service-role only; RLS enabled with no client policies.';
COMMENT ON COLUMN public.recovery_attempts.caller_key IS
  'Server-side hash of caller identity (never raw IP). Scope: (phone_number_hash, event_id, caller_key).';

-- ----------------------------------------------------------------------------
-- F5 (D.2.4 / D6): organizer_sessions -- durable organizer session store
-- Column-for-column behind TA-1a's OrganizerSessionRecord (commit 47983f8):
--   sessionId        -> id
--   tokenHash        -> token_hash        (UNIQUE; raw token never stored)
--   csrfTokenHash    -> csrf_token_hash
--   organizer.id     -> user_id (FK profiles; id == Supabase auth user id)
--   organizer.email  -> organizer_email
--   organizer.name   -> organizer_name
--   organizer.role   -> role ('owner' | 'manager', CHECK mirrors TA-1a)
--   organizer.source -> source ('supabase' | 'preview', CHECK mirrors TA-1a)
--   createdAt        -> created_at
--   lastActivityAt   -> last_active_at
--   absoluteExpiresAt-> absolute_expires_at (12h, D6)
--   idleExpiresAt    -> idle_expires_at (2h idle, <= absolute, CHECK below)
--   revokedAt        -> revoked_at
-- TA-1a itself keeps the in-memory store; B.2+ binds this table to the
-- OrganizerSessionStore interface without changing middleware contracts.
-- ----------------------------------------------------------------------------
CREATE TABLE public.organizer_sessions (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token_hash VARCHAR(128) NOT NULL UNIQUE,
  csrf_token_hash VARCHAR(128) NOT NULL,
  organizer_email TEXT NOT NULL,
  organizer_name TEXT,
  role VARCHAR(16) NOT NULL CHECK (role IN ('owner', 'manager')),
  source VARCHAR(16) NOT NULL CHECK (source IN ('supabase', 'preview')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now()),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now()),
  absolute_expires_at TIMESTAMPTZ NOT NULL,
  idle_expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  CHECK (idle_expires_at <= absolute_expires_at),
  CHECK (absolute_expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_organizer_sessions_user
  ON public.organizer_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_organizer_sessions_expires
  ON public.organizer_sessions(absolute_expires_at);
CREATE INDEX IF NOT EXISTS idx_organizer_sessions_idle_expires
  ON public.organizer_sessions(idle_expires_at);

COMMENT ON TABLE public.organizer_sessions IS
  'TA-1b.1/D.2.4 + D6: server-side organizer sessions (12h absolute / 2h idle). Only salted token hashes stored. Service-role only; RLS enabled with no client policies.';

-- ----------------------------------------------------------------------------
-- F6 (D.2.5 / D9): rate_limits -- shared Postgres fixed-window counters
-- RT-1 constants are preserved unchanged in application code (B.6); this
-- table is the single-vendor store. access_code_rate_limits (baseline)
-- remains the dedicated store for verify_event_access_code.
-- ----------------------------------------------------------------------------
CREATE TABLE public.rate_limits (
  scope_key TEXT PRIMARY KEY,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now()),
  count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  blocked_until TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_blocked
  ON public.rate_limits(blocked_until) WHERE blocked_until IS NOT NULL;

COMMENT ON TABLE public.rate_limits IS
  'TA-1b.1/D.2.5 + D9: shared rate-limiter counters keyed by scope_key (single-vendor Postgres store, B.6). Service-role only; RLS enabled with no client policies.';

-- RLS for the three new tables: enabled, ZERO client policies =
-- deny-all for anon/authenticated; service_role bypasses RLS (D1 BFF).
ALTER TABLE public.recovery_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizer_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- F7 (D4): remove permissive public-read surface (BFF is the only client)
-- Under D1 the React app never queries Supabase directly; Express uses the
-- service role server-side. Direct anon reads are therefore denied by
-- absence of policy + revoked grants (F9).
-- ----------------------------------------------------------------------------

-- F7a: events -- drop the public policy; owner/manage and manager-read remain.
DROP POLICY IF EXISTS "Public events readable by all" ON public.events;

-- F7b: contributions -- drop the public policy; organizer policy (deployed
-- tighter version from baseline) and the INSERT deny policy remain.
DROP POLICY IF EXISTS "Public can view accepted contributions" ON public.contributions;

-- F7c: media_objects -- recreate WITHOUT the public-visibility branch.
-- Organizer branches are preserved verbatim (owner; manager with
-- can_view_album). Policy renamed to describe its remaining intent.
DROP POLICY IF EXISTS "Media objects readable for visible events" ON public.media_objects;
CREATE POLICY "Organizers read media for their events" ON public.media_objects
  FOR SELECT USING (
    is_deleted = FALSE AND (
      EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.id = media_objects.event_id
          AND (
            e.owner_id = auth.uid()
            OR EXISTS (
              SELECT 1 FROM public.event_memberships em
              JOIN public.manager_permissions mp ON mp.membership_id = em.id
              WHERE em.event_id = e.id
                AND em.user_id = auth.uid()
                AND mp.can_view_album = TRUE
            )
          )
      )
    )
  );

-- F7d: storage read -- recreate WITHOUT the public-accepted-photo branch.
-- Owner and permitted-manager branches preserved; folder reference fully
-- qualified (baseline fix (d) applies here too). Guest/private access
-- continues via Express-issued signed URLs under service_role (B.5).
DROP POLICY IF EXISTS "Storage read access" ON storage.objects;
CREATE POLICY "Storage read access" ON storage.objects
  FOR SELECT
  USING (
    bucket_id = 'sonkha-media'
    AND (
      EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.id::text = (storage.foldername(storage.objects.name))[2]
          AND e.owner_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.event_memberships em
        JOIN public.manager_permissions mp ON mp.membership_id = em.id
        WHERE em.event_id::text = (storage.foldername(storage.objects.name))[2]
          AND em.user_id = auth.uid()
          AND (mp.can_view_album = TRUE OR mp.can_download_photos = TRUE)
      )
    )
  );

-- ----------------------------------------------------------------------------
-- F8 (D4): EXECUTE lock-down on SECURITY DEFINER functions
-- Baseline grants (v3 §20) gave EXECUTE to anon + authenticated. D4 revokes
-- that: only service_role (Express server-side, D1) may call the RPCs.
-- reserve_contribution_slot keeps its internal identity checks (auth.uid()
-- owner/manager cases and service_role + trusted-user delegation case),
-- so authorized organizer delegation still works through the server.
-- set_updated_at() is SECURITY INVOKER (trigger-only) and is not touched.
-- ----------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.reserve_contribution_slot(UUID, VARCHAR, TEXT, VARCHAR, BIGINT, TEXT, UUID, VARCHAR, INTEGER, INTEGER, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.confirm_contribution_upload(UUID, INTEGER, INTEGER, BIGINT, VARCHAR) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.remove_contribution(UUID, UUID, VARCHAR) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.verify_event_access_code(VARCHAR) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.reserve_contribution_slot(UUID, VARCHAR, TEXT, VARCHAR, BIGINT, TEXT, UUID, VARCHAR, INTEGER, INTEGER, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_contribution_upload(UUID, INTEGER, INTEGER, BIGINT, VARCHAR) TO service_role;
GRANT EXECUTE ON FUNCTION public.remove_contribution(UUID, UUID, VARCHAR) TO service_role;
GRANT EXECUTE ON FUNCTION public.verify_event_access_code(VARCHAR) TO service_role;

-- ----------------------------------------------------------------------------
-- F9 (D4 + Task 24 staging finding): table-privilege lock-down
-- Task 24 verified every postgres-created staging table receives default
-- grants to anon/authenticated/service_role (Dxtm) via the ensure_rls
-- trigger. Under D1 only service_role needs table access. Revoke broadly,
-- grant explicitly, and set default privileges so future postgres-created
-- tables in public inherit the same posture.
-- ----------------------------------------------------------------------------
REVOKE ALL ON public.profiles,
  public.events,
  public.event_access_codes,
  public.access_code_rate_limits,
  public.event_memberships,
  public.manager_permissions,
  public.guest_sessions,
  public.guest_recoveries,
  public.access_grants,
  public.media_objects,
  public.contributions,
  public.capacity_purchases,
  public.payment_transactions,
  public.album_extensions,
  public.activity_logs,
  public.notifications,
  public.recovery_attempts,
  public.organizer_sessions,
  public.rate_limits
  FROM PUBLIC, anon, authenticated;

GRANT ALL ON public.profiles,
  public.events,
  public.event_access_codes,
  public.access_code_rate_limits,
  public.event_memberships,
  public.manager_permissions,
  public.guest_sessions,
  public.guest_recoveries,
  public.access_grants,
  public.media_objects,
  public.contributions,
  public.capacity_purchases,
  public.payment_transactions,
  public.album_extensions,
  public.activity_logs,
  public.notifications,
  public.recovery_attempts,
  public.organizer_sessions,
  public.rate_limits
  TO service_role;

-- Future tables created by the migration role inherit the locked posture.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON TABLES TO service_role;

COMMIT;

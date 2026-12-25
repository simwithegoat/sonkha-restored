-- ============================================================================
-- SONKHA -- TA-1b.1 BASELINE MIGRATION (deployed-schema parity)
-- Brand: Sonkha - Gather every moment
-- File: supabase/migrations/20261225000000_ta1b1_baseline.sql
-- Base commit: 47983f8 (origin/main at authoring time)
--
-- PURPOSE (Phase B decision D7): capture the DEPLOYED production schema as
-- the recorded baseline. Source text: repository v3 migration
-- (20261101000000_sonkha_secure_schema_v3.sql), which the Phase B.1
-- assessment verified matches deployed production exhaustively
-- (16 tables / 167 cols / 28 policies / 30 unique+check / 37 indexes /
-- 5 functions / 3 triggers / bucket) with ONE exception, corrected below.
--
-- Intentional, documented deviations from the v3 file text:
-- (a) pg_catalog.gen_random_uuid() replaces the v3 uuid defaults: fresh read-only
--     catalog capture (2026-12-25) confirms deployed defaults ARE
--     gen_random_uuid(); core PG13+ function, no extension dependency.
-- (b) Contributions policy uses the DEPLOYED tighter definition
--     ("Organizers read permitted event contributions": owner OR member
--     with can_view_dashboard OR can_view_album) per D7. Exact deployed
--     qual captured read-only 2026-12-25.
-- (c) Media-objects policy public branch uses the DEPLOYED definition
--     (visibility='public' AND status IN ('live','completed')); a second,
--     minor deployed tightening not noted in the earlier drift list.
-- (d) storage.foldername(storage.objects.name) is qualified as
--     storage.foldername(storage.objects.name): unqualified `name` inside
--     the events EXISTS subquery binds to events.name, silently breaking
--     the owner branch (visible in deployed pg_policies deparse).
--
-- SCOPE WARNING: applies to an EMPTY database (SONKHA-STAGING bootstrap).
-- Do not apply to production as-is; production has data-path differences
-- (see supabase/TA1B1_MAPPING_AND_ROLLBACK.md). Creates 16 tables, 5
-- functions, 3 triggers, 25 public policies, 3 storage policies, bucket.
-- Hardening changes (D4/D5/D.2) live in the FOLLOWING migration file.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. EXTENSIONS
-- ----------------------------------------------------------------------------
-- None required: primary-key defaults use pg_catalog.gen_random_uuid()
-- (core since PG13), matching deployed catalog defaults exactly.

-- ----------------------------------------------------------------------------
-- 2. CORE UTILITY FUNCTIONS & TIMESTAMP TRIGGERS
-- ----------------------------------------------------------------------------
-- Hardened with empty search_path to prevent schema search-path hijacking (L-2)
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = pg_catalog.timezone('utc'::text, pg_catalog.now());
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. PROFILES (Registered Host & Organizer Users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT,
  phone_number TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now())
);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. EVENTS (Lifecycle, Quota, Expiry, and Primary Access Code)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.events (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  description TEXT,
  cover_image_url TEXT,
  event_date TIMESTAMPTZ NOT NULL,
  end_date TIMESTAMPTZ,
  time_zone VARCHAR(64) NOT NULL DEFAULT 'Africa/Lusaka',
  visibility VARCHAR(16) NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'private')),
  status VARCHAR(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'live', 'completed')),
  album_status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (album_status IN ('active', 'expired')),
  
  -- Expiry and duration settings (e.g., 30, 90, 180 days)
  album_duration_days INTEGER NOT NULL DEFAULT 90 CHECK (album_duration_days > 0),
  opened_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  grace_period_days INTEGER NOT NULL DEFAULT 30 CHECK (grace_period_days >= 0),
  
  -- Capacity configuration
  hard_capacity INTEGER NOT NULL DEFAULT 5000 CHECK (hard_capacity > 0),
  overflow_buffer INTEGER NOT NULL DEFAULT 500 CHECK (overflow_buffer >= 0),
  max_contributions_per_guest INTEGER NOT NULL DEFAULT 20 CHECK (max_contributions_per_guest > 0),
  
  -- Purchasing rules: 'owner_only', 'all_managers', 'owner_and_selected'
  capacity_purchase_policy VARCHAR(32) NOT NULL DEFAULT 'owner_and_selected' 
    CHECK (capacity_purchase_policy IN ('owner_only', 'all_managers', 'owner_and_selected')),

  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now())
);

DROP TRIGGER IF EXISTS trg_events_updated_at ON public.events;
CREATE TRIGGER trg_events_updated_at
  BEFORE UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. EVENT ACCESS CODES (Authoritative Single Source of Truth for Access Codes)
-- ----------------------------------------------------------------------------
-- Security Architecture:
-- 1. All access codes (primary and auxiliary) reside EXCLUSIVELY in this table.
-- 2. The events table contains NO access_code column, preventing leaks via "SELECT * FROM events".
-- 3. Direct client SELECT is blocked via RLS (USING FALSE).
-- 4. Owners manage codes via RLS (scoped by owner_id).
-- 5. Guests verify codes strictly via the rate-limited verify_event_access_code() RPC.
CREATE TABLE IF NOT EXISTS public.event_access_codes (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_primary BOOLEAN NOT NULL DEFAULT true,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now())
);

-- ----------------------------------------------------------------------------
-- 5.1 ACCESS CODE RATE LIMITS (Concurrency-safe IP-based Brute-Force Protection)
-- ----------------------------------------------------------------------------
-- Tracks consecutive verification attempts per client IP to prevent online dictionary attacks.
-- Direct client access is denied; managed strictly by verify_event_access_code().
CREATE TABLE IF NOT EXISTS public.access_code_rate_limits (
  ip_address VARCHAR(64) PRIMARY KEY,
  attempt_count INTEGER NOT NULL DEFAULT 1,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now()),
  blocked_until TIMESTAMPTZ
);

-- ----------------------------------------------------------------------------
-- 6. EVENT MEMBERSHIPS (Delegated Managers & Co-Hosts)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_memberships (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role VARCHAR(16) NOT NULL DEFAULT 'manager' CHECK (role IN ('owner', 'manager')),
  invited_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now()),
  UNIQUE(event_id, user_id)
);

-- ----------------------------------------------------------------------------
-- 7. MANAGER PERMISSIONS (Granular Capability Flags)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.manager_permissions (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  membership_id UUID NOT NULL REFERENCES public.event_memberships(id) ON DELETE CASCADE UNIQUE,
  can_view_dashboard BOOLEAN NOT NULL DEFAULT true,
  can_view_album BOOLEAN NOT NULL DEFAULT true,
  can_add_photos BOOLEAN NOT NULL DEFAULT true,
  can_remove_photos BOOLEAN NOT NULL DEFAULT false,
  can_download_photos BOOLEAN NOT NULL DEFAULT true,
  can_download_full_album BOOLEAN NOT NULL DEFAULT false,
  can_manage_event_status BOOLEAN NOT NULL DEFAULT false,
  can_reopen_event BOOLEAN NOT NULL DEFAULT false,
  can_purchase_capacity BOOLEAN NOT NULL DEFAULT false,
  can_manage_managers BOOLEAN NOT NULL DEFAULT false,
  can_change_access_settings BOOLEAN NOT NULL DEFAULT false,
  can_extend_album BOOLEAN NOT NULL DEFAULT false,
  can_delete_event BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now())
);

DROP TRIGGER IF EXISTS trg_manager_permissions_updated_at ON public.manager_permissions;
CREATE TRIGGER trg_manager_permissions_updated_at
  BEFORE UPDATE ON public.manager_permissions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. GUEST SESSIONS (Event-Bound Anonymous Participation)
-- ----------------------------------------------------------------------------
-- Raw tokens are never stored; only sha256 token hashes
CREATE TABLE IF NOT EXISTS public.guest_sessions (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  session_token_hash VARCHAR(128) NOT NULL UNIQUE,
  display_name VARCHAR(64) DEFAULT 'Guest',
  phone_number_hash VARCHAR(128),
  is_verified BOOLEAN NOT NULL DEFAULT false,
  device_fingerprint VARCHAR(128),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now()),
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now())
);

-- ----------------------------------------------------------------------------
-- 9. GUEST RECOVERIES (Phone Hash + OTP for Multi-Device Continuity)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.guest_recoveries (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  phone_number_hash VARCHAR(128) NOT NULL,
  otp_hash VARCHAR(128) NOT NULL,
  attempts_count INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now())
);

-- ----------------------------------------------------------------------------
-- 10. ACCESS GRANTS (Private Event Invitations & Token Links)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.access_grants (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  grant_token_hash VARCHAR(128) NOT NULL UNIQUE,
  max_uses INTEGER DEFAULT 1,
  current_uses INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now())
);

-- ----------------------------------------------------------------------------
-- 11. MEDIA OBJECTS (Catalog of Finalized Storage Assets)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_objects (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  mime_type VARCHAR(64) NOT NULL,
  byte_size BIGINT NOT NULL CHECK (byte_size > 0),
  width INTEGER,
  height INTEGER,
  thumbnail_path TEXT,
  checksum_sha256 VARCHAR(64),
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now())
);

-- ----------------------------------------------------------------------------
-- 12. CONTRIBUTIONS (Atomic Slot Reservation & Contribution Lifecycle)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contributions (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  guest_session_id UUID REFERENCES public.guest_sessions(id) ON DELETE SET NULL,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  media_object_id UUID REFERENCES public.media_objects(id) ON DELETE SET NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  state VARCHAR(32) NOT NULL DEFAULT 'pending_upload' 
    CHECK (state IN ('pending_upload', 'accepted', 'rejected', 'deleted')),
  contributor_role VARCHAR(16) NOT NULL DEFAULT 'guest' CHECK (contributor_role IN ('guest', 'manager', 'owner')),
  
  -- Denormalized attributes to allow instant reservation before storage object exists
  contributor_name VARCHAR(128) NOT NULL DEFAULT 'Guest',
  storage_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type VARCHAR(64) NOT NULL,
  byte_size BIGINT NOT NULL CHECK (byte_size > 0),
  width INTEGER,
  height INTEGER,
  caption VARCHAR(280),
  
  accepted_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  deleted_by_role VARCHAR(16),
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now()),
  UNIQUE(event_id, idempotency_key)
);

-- ----------------------------------------------------------------------------
-- 13. CAPACITY PURCHASES (Packs & Commercial Allocations)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.capacity_purchases (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  purchased_by_user_id UUID REFERENCES public.profiles(id),
  purchaser_name VARCHAR(128),
  capacity_units INTEGER NOT NULL CHECK (capacity_units > 0),
  amount_paid DECIMAL(10,2) NOT NULL CHECK (amount_paid >= 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'ZMW',
  status VARCHAR(24) NOT NULL DEFAULT 'pending' 
    CHECK (status IN ('pending', 'completed', 'failed', 'refunded')),
  provider VARCHAR(32) NOT NULL DEFAULT 'momo_sandbox',
  provider_reference VARCHAR(128) UNIQUE,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now())
);

-- ----------------------------------------------------------------------------
-- 14. PAYMENT TRANSACTIONS (Auditable Mobile Money / Card Ledger)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  capacity_purchase_id UUID REFERENCES public.capacity_purchases(id) ON DELETE SET NULL,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  payer_phone_masked VARCHAR(32),
  payer_email TEXT,
  amount DECIMAL(10,2) NOT NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'ZMW',
  channel VARCHAR(32) NOT NULL, -- 'mtn_momo', 'airtel_money', 'card', 'test_sandbox'
  provider_tx_id VARCHAR(128) UNIQUE,
  status VARCHAR(24) NOT NULL CHECK (status IN ('pending', 'successful', 'failed', 'cancelled')),
  raw_response JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now())
);

-- ----------------------------------------------------------------------------
-- 15. ALBUM EXTENSIONS (Auditable Duration Increases)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.album_extensions (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  extended_by UUID NOT NULL REFERENCES public.profiles(id),
  days_added INTEGER NOT NULL CHECK (days_added > 0),
  previous_expires_at TIMESTAMPTZ NOT NULL,
  new_expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now())
);

-- ----------------------------------------------------------------------------
-- 16. ACTIVITY LOGS (Auditable Event Action History)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  actor_id UUID,
  actor_role VARCHAR(16) NOT NULL, -- 'owner', 'manager', 'guest', 'system'
  actor_name VARCHAR(128) NOT NULL DEFAULT 'System',
  action VARCHAR(64) NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now())
);

-- ----------------------------------------------------------------------------
-- 17. NOTIFICATIONS (Organizer & Guest In-App Notifications)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  recipient_type VARCHAR(16) NOT NULL DEFAULT 'organizer' CHECK (recipient_type IN ('organizer', 'guest_session', 'all')),
  guest_session_id UUID REFERENCES public.guest_sessions(id) ON DELETE CASCADE,
  title VARCHAR(128) NOT NULL,
  message TEXT NOT NULL,
  category VARCHAR(32) NOT NULL, -- 'capacity', 'event_status', 'contribution', 'expiry'
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.timezone('utc'::text, pg_catalog.now())
);

-- ----------------------------------------------------------------------------
-- 18. PERFORMANCE & INTEGRITY INDEXES
-- ----------------------------------------------------------------------------
-- Note: idx_events_access_code was removed to resolve M-2 (UNIQUE constraint already indexes it)
CREATE INDEX IF NOT EXISTS idx_events_status ON public.events(status, album_status);
CREATE INDEX IF NOT EXISTS idx_event_access_codes_event ON public.event_access_codes(event_id);
CREATE INDEX IF NOT EXISTS idx_contributions_event_state ON public.contributions(event_id, state);
CREATE INDEX IF NOT EXISTS idx_contributions_guest_session ON public.contributions(guest_session_id, state);
CREATE INDEX IF NOT EXISTS idx_contributions_accepted_timeline ON public.contributions(event_id, accepted_at DESC) WHERE state = 'accepted';
CREATE INDEX IF NOT EXISTS idx_contributions_storage_path ON public.contributions(storage_path); -- Resolves H-2
CREATE INDEX IF NOT EXISTS idx_guest_sessions_event ON public.guest_sessions(event_id);
CREATE INDEX IF NOT EXISTS idx_guest_sessions_token_hash ON public.guest_sessions(session_token_hash);
CREATE INDEX IF NOT EXISTS idx_activity_logs_event ON public.activity_logs(event_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON public.notifications(event_id, recipient_type, guest_session_id, is_read);
CREATE INDEX IF NOT EXISTS idx_access_code_rate_limits_blocked ON public.access_code_rate_limits(blocked_until) WHERE blocked_until IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 19. ATOMIC CAPACITY & CONTRIBUTION STORED PROCEDURES (HARDENED)
-- ----------------------------------------------------------------------------

-- A. Atomic Slot Reservation (concurrency-safe, search_path='', context-verified)
-- Resolves: C-1 (impersonation), C-3 (search_path), H-5 (null guest bypass), H-7 (isolation)
CREATE OR REPLACE FUNCTION public.reserve_contribution_slot(
  p_event_id UUID,
  p_idempotency_key VARCHAR,
  p_file_name TEXT,
  p_mime_type VARCHAR,
  p_byte_size BIGINT,
  p_caption TEXT DEFAULT NULL,
  p_guest_session_id UUID DEFAULT NULL,
  p_session_token_hash VARCHAR DEFAULT NULL,
  p_width INTEGER DEFAULT NULL,
  p_height INTEGER DEFAULT NULL,
  p_trusted_server_user_id UUID DEFAULT NULL
)
RETURNS TABLE(
  contribution_id UUID,
  granted BOOLEAN,
  state VARCHAR,
  storage_path TEXT,
  error_code TEXT,
  already_exists BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event public.events%ROWTYPE;
  v_caller_uid UUID;
  v_is_service_role BOOLEAN;
  v_effective_role VARCHAR(16) := 'guest';
  v_effective_user_id UUID := NULL;
  v_effective_session_id UUID := NULL;
  v_contributor_name VARCHAR(128) := 'Guest';
  v_existing_id UUID;
  v_existing_state VARCHAR(32);
  v_existing_path TEXT;
  v_total_reserved INTEGER;
  v_guest_reserved INTEGER;
  v_new_id UUID;
  v_sanitized_name TEXT;
  v_target_path TEXT;
  v_allowed_mimes TEXT[] := ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
BEGIN
  -- 1. Input sanitization and MIME validation
  IF p_mime_type IS NULL OR NOT (p_mime_type = ANY(v_allowed_mimes)) THEN
    RETURN QUERY SELECT NULL::UUID, FALSE, NULL::VARCHAR, NULL::TEXT, 'INVALID_MIME_TYPE', FALSE;
    RETURN;
  END IF;

  IF p_byte_size IS NULL OR p_byte_size <= 0 OR p_byte_size > 26214400 THEN
    RETURN QUERY SELECT NULL::UUID, FALSE, NULL::VARCHAR, NULL::TEXT, 'FILE_SIZE_OUT_OF_BOUNDS', FALSE;
    RETURN;
  END IF;

  -- 2. Concurrency control: Row-lock the event to serialize capacity evaluations
  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::UUID, FALSE, NULL::VARCHAR, NULL::TEXT, 'EVENT_NOT_FOUND', FALSE;
    RETURN;
  END IF;

  -- 3. Event Lifecycle Checks
  IF v_event.status = 'completed' THEN
    RETURN QUERY SELECT NULL::UUID, FALSE, NULL::VARCHAR, NULL::TEXT, 'EVENT_COMPLETED', FALSE;
    RETURN;
  ELSIF v_event.status != 'live' THEN
    RETURN QUERY SELECT NULL::UUID, FALSE, NULL::VARCHAR, NULL::TEXT, 'EVENT_NOT_LIVE', FALSE;
    RETURN;
  END IF;

  IF v_event.album_status = 'expired' THEN
    RETURN QUERY SELECT NULL::UUID, FALSE, NULL::VARCHAR, NULL::TEXT, 'ALBUM_EXPIRED', FALSE;
    RETURN;
  END IF;

  -- 4. Idempotency Check
  SELECT id, contributions.state, contributions.storage_path 
  INTO v_existing_id, v_existing_state, v_existing_path
  FROM public.contributions
  WHERE event_id = p_event_id AND idempotency_key = p_idempotency_key;

  IF FOUND THEN
    -- If already accepted or pending, return existing reservation
    IF v_existing_state IN ('accepted', 'pending_upload') THEN
      RETURN QUERY SELECT v_existing_id, TRUE, v_existing_state, v_existing_path, NULL::TEXT, TRUE;
      RETURN;
    ELSE
      -- Rejected or deleted items cannot be confirmed via old idempotency key
      RETURN QUERY SELECT v_existing_id, FALSE, v_existing_state, v_existing_path, 'CONTRIBUTION_ALREADY_TERMINATED', TRUE;
      RETURN;
    END IF;
  END IF;

  -- 5. Cryptographic / Context Identity Resolution (Fixes C-1: Never trust client role assertions)
  v_caller_uid := auth.uid();
  v_is_service_role := (
    SESSION_USER IN ('postgres', 'service_role')
    OR pg_catalog.coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
  );

  -- Case A: Authenticated Owner
  IF v_caller_uid IS NOT NULL AND v_caller_uid = v_event.owner_id THEN
    v_effective_role := 'owner';
    v_effective_user_id := v_caller_uid;
    SELECT pg_catalog.coalesce(full_name, 'Event Host') INTO v_contributor_name FROM public.profiles WHERE id = v_caller_uid;

  -- Case B: Authenticated Manager with can_add_photos permission (Fixes H-1 / H-6)
  ELSIF v_caller_uid IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.event_memberships em
    JOIN public.manager_permissions mp ON mp.membership_id = em.id
    WHERE em.event_id = p_event_id AND em.user_id = v_caller_uid AND mp.can_add_photos = TRUE
  ) THEN
    v_effective_role := 'manager';
    v_effective_user_id := v_caller_uid;
    SELECT pg_catalog.coalesce(full_name, 'Event Manager') INTO v_contributor_name FROM public.profiles WHERE id = v_caller_uid;

  -- Case C: Trusted Server (service_role) acting on behalf of verified host user
  ELSIF v_is_service_role AND p_trusted_server_user_id IS NOT NULL THEN
    IF p_trusted_server_user_id = v_event.owner_id THEN
      v_effective_role := 'owner';
      v_effective_user_id := p_trusted_server_user_id;
      SELECT pg_catalog.coalesce(full_name, 'Event Host') INTO v_contributor_name FROM public.profiles WHERE id = p_trusted_server_user_id;
    ELSIF EXISTS (
      SELECT 1 FROM public.event_memberships em
      JOIN public.manager_permissions mp ON mp.membership_id = em.id
      WHERE em.event_id = p_event_id AND em.user_id = p_trusted_server_user_id AND mp.can_add_photos = TRUE
    ) THEN
      v_effective_role := 'manager';
      v_effective_user_id := p_trusted_server_user_id;
      SELECT pg_catalog.coalesce(full_name, 'Event Manager') INTO v_contributor_name FROM public.profiles WHERE id = p_trusted_server_user_id;
    ELSE
      RETURN QUERY SELECT NULL::UUID, FALSE, NULL::VARCHAR, NULL::TEXT, 'UNAUTHORIZED_ORGANIZER_DELEGATION', FALSE;
      RETURN;
    END IF;

  -- Case D: Anonymous Guest Session (Fixes H-5: Enforce strict session hash and event binding)
  ELSE
    v_effective_role := 'guest';
    IF p_guest_session_id IS NULL OR p_session_token_hash IS NULL THEN
      RETURN QUERY SELECT NULL::UUID, FALSE, NULL::VARCHAR, NULL::TEXT, 'GUEST_SESSION_REQUIRED', FALSE;
      RETURN;
    END IF;

    SELECT id, display_name INTO v_effective_session_id, v_contributor_name 
    FROM public.guest_sessions 
    WHERE id = p_guest_session_id 
      AND event_id = p_event_id
      AND session_token_hash = p_session_token_hash
      AND last_active_at > (pg_catalog.timezone('utc'::text, pg_catalog.now()) - INTERVAL '90 days');

    IF v_effective_session_id IS NULL THEN
      RETURN QUERY SELECT NULL::UUID, FALSE, NULL::VARCHAR, NULL::TEXT, 'INVALID_OR_EXPIRED_GUEST_SESSION', FALSE;
      RETURN;
    END IF;
  END IF;

  -- 6. Clean up expired pending uploads (>15 min) for this event prior to capacity calculation
  UPDATE public.contributions
  SET state = 'rejected', deleted_at = pg_catalog.timezone('utc'::text, pg_catalog.now())
  WHERE event_id = p_event_id 
    AND state = 'pending_upload' 
    AND created_at < (pg_catalog.timezone('utc'::text, pg_catalog.now()) - INTERVAL '15 minutes');

  -- 7. Evaluate Guest Personal Quota (Guests strictly checked against max_contributions_per_guest)
  IF v_effective_role = 'guest' THEN
    SELECT COUNT(*) INTO v_guest_reserved
    FROM public.contributions
    WHERE event_id = p_event_id 
      AND guest_session_id = v_effective_session_id 
      AND contributor_role = 'guest'
      AND state IN ('accepted', 'pending_upload');

    IF v_guest_reserved >= v_event.max_contributions_per_guest THEN
      RETURN QUERY SELECT NULL::UUID, FALSE, NULL::VARCHAR, NULL::TEXT, 'GUEST_LIMIT_REACHED', FALSE;
      RETURN;
    END IF;
  END IF;

  -- 8. Evaluate Event Total Capacity (hard capacity + buffer)
  SELECT COUNT(*) INTO v_total_reserved
  FROM public.contributions
  WHERE event_id = p_event_id AND state IN ('accepted', 'pending_upload');

  IF v_total_reserved >= (v_event.hard_capacity + v_event.overflow_buffer) THEN
    RETURN QUERY SELECT NULL::UUID, FALSE, NULL::VARCHAR, NULL::TEXT, 'ALBUM_CAPACITY_EXHAUSTED', FALSE;
    RETURN;
  END IF;

  -- 9. Insert Reserved Slot
  v_new_id := pg_catalog.gen_random_uuid();
  v_sanitized_name := pg_catalog.regexp_replace(pg_catalog.coalesce(p_file_name, 'photo.jpg'), '[^a-zA-Z0-9._-]', '_', 'g');
  v_target_path := 'events/' || p_event_id::text || '/' || v_new_id::text || '_' || v_sanitized_name;

  INSERT INTO public.contributions (
    id,
    event_id,
    guest_session_id,
    user_id,
    idempotency_key,
    state,
    contributor_role,
    contributor_name,
    storage_path,
    file_name,
    mime_type,
    byte_size,
    width,
    height,
    caption,
    created_at
  ) VALUES (
    v_new_id,
    p_event_id,
    v_effective_session_id,
    v_effective_user_id,
    p_idempotency_key,
    'pending_upload',
    v_effective_role,
    pg_catalog.coalesce(v_contributor_name, 'Guest'),
    v_target_path,
    p_file_name,
    p_mime_type,
    p_byte_size,
    p_width,
    p_height,
    p_caption,
    pg_catalog.timezone('utc'::text, pg_catalog.now())
  );

  RETURN QUERY SELECT v_new_id, TRUE, 'pending_upload'::VARCHAR, v_target_path, NULL::TEXT, FALSE;
END;
$$;

-- B. Atomic Upload Confirmation (Fixes H-4: State corruption guard & capacity lock)
CREATE OR REPLACE FUNCTION public.confirm_contribution_upload(
  p_contribution_id UUID,
  p_width INTEGER DEFAULT NULL,
  p_height INTEGER DEFAULT NULL,
  p_byte_size BIGINT DEFAULT NULL,
  p_checksum_sha256 VARCHAR DEFAULT NULL
)
RETURNS TABLE(
  success BOOLEAN,
  contribution_id UUID,
  state VARCHAR,
  accepted_at TIMESTAMPTZ,
  media_object_id UUID,
  error_code TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_contrib public.contributions%ROWTYPE;
  v_event public.events%ROWTYPE;
  v_media_id UUID;
BEGIN
  -- Row-lock contribution
  SELECT * INTO v_contrib FROM public.contributions WHERE id = p_contribution_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, NULL::VARCHAR, NULL::TIMESTAMPTZ, NULL::UUID, 'CONTRIBUTION_NOT_FOUND'::TEXT;
    RETURN;
  END IF;

  -- Idempotency check: Already confirmed accepted
  IF v_contrib.state = 'accepted' THEN
    RETURN QUERY SELECT TRUE, v_contrib.id, v_contrib.state, v_contrib.accepted_at, v_contrib.media_object_id, NULL::TEXT;
    RETURN;
  END IF;

  -- Fixes H-4: NEVER allow confirming rejected or deleted records
  IF v_contrib.state != 'pending_upload' THEN
    RETURN QUERY SELECT FALSE, v_contrib.id, v_contrib.state, NULL::TIMESTAMPTZ, NULL::UUID, 'INVALID_STATE_TRANSITION'::TEXT;
    RETURN;
  END IF;

  -- Size verification guard: ensure final confirmed size does not exceed 25MB limit
  IF p_byte_size IS NOT NULL AND (p_byte_size <= 0 OR p_byte_size > 26214400) THEN
    RETURN QUERY SELECT FALSE, v_contrib.id, v_contrib.state, NULL::TIMESTAMPTZ, NULL::UUID, 'FILE_SIZE_OUT_OF_BOUNDS'::TEXT;
    RETURN;
  END IF;

  -- Verify physical storage asset exists in sonkha-media bucket if storage table is accessible
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_tables WHERE schemaname = 'storage' AND tablename = 'objects') THEN
    IF NOT EXISTS (
      SELECT 1 FROM storage.objects
      WHERE bucket_id = 'sonkha-media' AND name = v_contrib.storage_path
    ) THEN
      RETURN QUERY SELECT FALSE, v_contrib.id, v_contrib.state, NULL::TIMESTAMPTZ, NULL::UUID, 'STORAGE_OBJECT_NOT_FOUND'::TEXT;
      RETURN;
    END IF;
  END IF;

  -- Verify event status has not completed or expired during upload transfer
  SELECT * INTO v_event FROM public.events WHERE id = v_contrib.event_id;
  IF v_event.album_status = 'expired' THEN
    UPDATE public.contributions SET state = 'rejected', deleted_at = pg_catalog.timezone('utc'::text, pg_catalog.now()) WHERE id = p_contribution_id;
    RETURN QUERY SELECT FALSE, v_contrib.id, 'rejected'::VARCHAR, NULL::TIMESTAMPTZ, NULL::UUID, 'ALBUM_EXPIRED'::TEXT;
    RETURN;
  END IF;

  -- Create corresponding media_objects catalog entry
  v_media_id := pg_catalog.gen_random_uuid();
  INSERT INTO public.media_objects (
    id,
    event_id,
    storage_path,
    file_name,
    mime_type,
    byte_size,
    width,
    height,
    checksum_sha256,
    created_at
  ) VALUES (
    v_media_id,
    v_contrib.event_id,
    v_contrib.storage_path,
    v_contrib.file_name,
    v_contrib.mime_type,
    pg_catalog.coalesce(p_byte_size, v_contrib.byte_size),
    pg_catalog.coalesce(p_width, v_contrib.width),
    pg_catalog.coalesce(p_height, v_contrib.height),
    p_checksum_sha256,
    pg_catalog.timezone('utc'::text, pg_catalog.now())
  )
  ON CONFLICT (storage_path) DO UPDATE SET
    width = EXCLUDED.width,
    height = EXCLUDED.height
  RETURNING id INTO v_media_id;

  -- Transition contribution state to accepted
  UPDATE public.contributions SET
    state = 'accepted',
    media_object_id = v_media_id,
    width = pg_catalog.coalesce(p_width, v_contrib.width),
    height = pg_catalog.coalesce(p_height, v_contrib.height),
    byte_size = pg_catalog.coalesce(p_byte_size, v_contrib.byte_size),
    accepted_at = pg_catalog.timezone('utc'::text, pg_catalog.now())
  WHERE id = p_contribution_id
  RETURNING * INTO v_contrib;

  RETURN QUERY SELECT TRUE, v_contrib.id, v_contrib.state, v_contrib.accepted_at, v_media_id, NULL::TEXT;
END;
$$;

-- C. Atomic Contribution Removal (Fixes H-6: Manager permissions & M-3: Idempotent deletion)
CREATE OR REPLACE FUNCTION public.remove_contribution(
  p_contribution_id UUID,
  p_guest_session_id UUID DEFAULT NULL,
  p_session_token_hash VARCHAR DEFAULT NULL
)
RETURNS TABLE(
  success BOOLEAN,
  message TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_contrib public.contributions%ROWTYPE;
  v_event public.events%ROWTYPE;
  v_caller_uid UUID;
  v_is_service_role BOOLEAN;
  v_is_authorized BOOLEAN := FALSE;
  v_actor_role VARCHAR(16) := 'guest';
  v_actor_name VARCHAR(128) := 'Guest';
BEGIN
  -- Row-lock contribution
  SELECT * INTO v_contrib FROM public.contributions WHERE id = p_contribution_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 'Contribution not found';
    RETURN;
  END IF;

  -- Fixes M-3: Idempotent exit if already deleted
  IF v_contrib.state = 'deleted' THEN
    RETURN QUERY SELECT TRUE, 'Contribution already deleted';
    RETURN;
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = v_contrib.event_id;
  v_caller_uid := auth.uid();
  v_is_service_role := (
    SESSION_USER IN ('postgres', 'service_role')
    OR pg_catalog.coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
  );

  -- 1. Authorization: Event Owner
  IF v_caller_uid IS NOT NULL AND v_caller_uid = v_event.owner_id THEN
    v_is_authorized := TRUE;
    v_actor_role := 'owner';
    v_actor_name := 'Event Owner';

  -- 2. Authorization: Event Manager (Fixes H-6: Strictly check can_remove_photos)
  ELSIF v_caller_uid IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.event_memberships em
    JOIN public.manager_permissions mp ON mp.membership_id = em.id
    WHERE em.event_id = v_contrib.event_id 
      AND em.user_id = v_caller_uid 
      AND mp.can_remove_photos = TRUE
  ) THEN
    v_is_authorized := TRUE;
    v_actor_role := 'manager';
    v_actor_name := 'Event Manager';

  -- 3. Authorization: Verified Guest Session owner
  ELSIF p_guest_session_id IS NOT NULL AND p_session_token_hash IS NOT NULL AND v_contrib.guest_session_id = p_guest_session_id THEN
    IF EXISTS (
      SELECT 1 FROM public.guest_sessions gs
      WHERE gs.id = p_guest_session_id 
        AND gs.event_id = v_contrib.event_id
        AND gs.session_token_hash = p_session_token_hash
    ) THEN
      v_is_authorized := TRUE;
      v_actor_role := 'guest';
      v_actor_name := v_contrib.contributor_name;
    END IF;

  -- 4. Authorization: Trusted Server Service Role
  ELSIF v_is_service_role THEN
    v_is_authorized := TRUE;
    v_actor_role := 'system';
    v_actor_name := 'System Administrator';
  END IF;

  IF NOT v_is_authorized THEN
    RETURN QUERY SELECT FALSE, 'Not authorized to remove this photo';
    RETURN;
  END IF;

  -- Perform removal
  UPDATE public.contributions SET
    state = 'deleted',
    deleted_at = pg_catalog.timezone('utc'::text, pg_catalog.now()),
    deleted_by_role = v_actor_role
  WHERE id = p_contribution_id;

  -- Soft delete media object if linked
  IF v_contrib.media_object_id IS NOT NULL THEN
    UPDATE public.media_objects SET is_deleted = TRUE WHERE id = v_contrib.media_object_id;
  END IF;

  -- Record audit log if deleted by owner or manager
  IF v_actor_role IN ('owner', 'manager') THEN
    INSERT INTO public.activity_logs (
      event_id,
      actor_id,
      actor_role,
      actor_name,
      action,
      metadata,
      created_at
    ) VALUES (
      v_contrib.event_id,
      v_caller_uid,
      v_actor_role,
      v_actor_name,
      'contribution_removed_by_organizer',
      jsonb_build_object('contribution_id', v_contrib.id, 'contributor_name', v_contrib.contributor_name),
      pg_catalog.timezone('utc'::text, pg_catalog.now())
    );

    IF v_contrib.guest_session_id IS NOT NULL THEN
      INSERT INTO public.notifications (
        event_id,
        recipient_type,
        guest_session_id,
        title,
        message,
        category,
        is_read,
        created_at
      ) VALUES (
        v_contrib.event_id,
        'guest_session',
        v_contrib.guest_session_id,
        'Photo Removed by Organizer',
        'An organizer removed one of your photos. Your contribution slot has been freed.',
        'contribution',
        FALSE,
        pg_catalog.timezone('utc'::text, pg_catalog.now())
      );
    END IF;
  END IF;

  RETURN QUERY SELECT TRUE, 'Photo removed and quota slot released';
END;
$$;

-- D. Secure Single-Code Verification Routine (Hardened Database Rate Limiting)
-- Resolves C-2 & Question 3 & 5:
-- 1. Evaluates attempts concurrency-safely against public.access_code_rate_limits.
-- 2. Sliding window of 60 seconds, burst limit of 60 attempts/min before a 60-second cooldown (protects shared venue Wi-Fi).
-- 3. Identical empty result set for blocked callers and invalid codes (prevents timing/existence leakage).
-- 4. Successful code match immediately resets failure counter for the caller's IP.
-- 5. Queries public.event_access_codes exclusively; events table contains no access_code column.
CREATE OR REPLACE FUNCTION public.verify_event_access_code(
  p_code VARCHAR
)
RETURNS TABLE(
  event_id UUID,
  event_name VARCHAR,
  visibility VARCHAR,
  status VARCHAR,
  album_status VARCHAR,
  cover_image_url TEXT,
  event_date TIMESTAMPTZ,
  max_contributions_per_guest INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clean_code VARCHAR;
  v_event public.events%ROWTYPE;
  v_client_ip VARCHAR(64);
  v_rate_limit public.access_code_rate_limits%ROWTYPE;
  v_now TIMESTAMPTZ := pg_catalog.timezone('utc'::text, pg_catalog.now());
  v_raw_ip TEXT;
BEGIN
  -- 1. Concurrency-Safe Client IP Extraction from PostgREST Request Headers
  BEGIN
    v_raw_ip := pg_catalog.nullif(pg_catalog.current_setting('request.headers', true)::json->>'cf-connecting-ip', '');
    IF v_raw_ip IS NULL THEN
      v_raw_ip := pg_catalog.nullif(pg_catalog.current_setting('request.headers', true)::json->>'x-forwarded-for', '');
    END IF;
    IF v_raw_ip IS NULL THEN
      v_raw_ip := pg_catalog.nullif(pg_catalog.current_setting('request.headers', true)::json->>'x-real-ip', '');
    END IF;
    IF v_raw_ip IS NOT NULL THEN
      v_client_ip := pg_catalog.trim(pg_catalog.split_part(v_raw_ip, ',', 1));
    ELSE
      v_client_ip := 'direct_client';
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_client_ip := 'direct_client';
  END;

  -- 2. Concurrency-Safe Check & Update of Rate Limit State (Row-lock per IP)
  SELECT * INTO v_rate_limit
  FROM public.access_code_rate_limits
  WHERE ip_address = v_client_ip
  FOR UPDATE;

  IF FOUND THEN
    -- Check if IP is currently in cooldown lockout
    IF v_rate_limit.blocked_until IS NOT NULL AND v_rate_limit.blocked_until > v_now THEN
      -- Silently return empty result (uniform response prevents oracle attacks)
      RETURN;
    END IF;

    -- Check if rate limit window (60s) has expired
    IF v_rate_limit.window_started_at < (v_now - INTERVAL '60 seconds') THEN
      -- Reset window
      UPDATE public.access_code_rate_limits
      SET attempt_count = 1,
          window_started_at = v_now,
          blocked_until = NULL
      WHERE ip_address = v_client_ip;
    ELSE
      -- Window still active: evaluate threshold (60 attempts/min allows shared venue Wi-Fi burst)
      IF v_rate_limit.attempt_count >= 60 THEN
        -- Exceeded threshold: apply short 60-second cooldown (throttles scripts without 15-min venue DoS)
        UPDATE public.access_code_rate_limits
        SET blocked_until = v_now + INTERVAL '60 seconds'
        WHERE ip_address = v_client_ip;
        RETURN;
      ELSE
        UPDATE public.access_code_rate_limits
        SET attempt_count = v_rate_limit.attempt_count + 1
        WHERE ip_address = v_client_ip;
      END IF;
    END IF;
  ELSE
    -- First attempt for this IP
    INSERT INTO public.access_code_rate_limits (ip_address, attempt_count, window_started_at)
    VALUES (v_client_ip, 1, v_now)
    ON CONFLICT (ip_address) DO UPDATE SET
      attempt_count = public.access_code_rate_limits.attempt_count + 1;
  END IF;

  -- 3. Code Sanitization
  v_clean_code := pg_catalog.upper(pg_catalog.trim(p_code));
  IF v_clean_code IS NULL OR pg_catalog.length(v_clean_code) < 3 THEN
    RETURN;
  END IF;

  -- 4. Authoritative Verification Query against event_access_codes
  SELECT e.* INTO v_event
  FROM public.events e
  JOIN public.event_access_codes ac ON ac.event_id = e.id
  WHERE ac.code = v_clean_code AND ac.is_active = TRUE
  LIMIT 1;

  IF NOT FOUND THEN
    -- Uniform empty return for invalid codes; attempt already recorded
    RETURN;
  END IF;

  -- 5. Successful Verification: Reset failed attempt counter for legitimate caller
  UPDATE public.access_code_rate_limits
  SET attempt_count = 0,
      blocked_until = NULL
  WHERE ip_address = v_client_ip;

  -- Update access code last used timestamp
  UPDATE public.event_access_codes 
  SET last_used_at = v_now
  WHERE code = v_clean_code;

  RETURN QUERY SELECT 
    v_event.id,
    v_event.name,
    v_event.visibility,
    v_event.status,
    v_event.album_status,
    v_event.cover_image_url,
    v_event.event_date,
    v_event.max_contributions_per_guest;
END;
$$;

-- ----------------------------------------------------------------------------
-- 20. PROCEDURE PERMISSIONS (Fixes H-3: Revoke default PUBLIC execution)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reserve_contribution_slot(UUID, VARCHAR, TEXT, VARCHAR, BIGINT, TEXT, UUID, VARCHAR, INTEGER, INTEGER, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.confirm_contribution_upload(UUID, INTEGER, INTEGER, BIGINT, VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.remove_contribution(UUID, UUID, VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.verify_event_access_code(VARCHAR) FROM PUBLIC;

-- Grant execution to authenticated users, anonymous callers, and service_role
GRANT EXECUTE ON FUNCTION public.reserve_contribution_slot(UUID, VARCHAR, TEXT, VARCHAR, BIGINT, TEXT, UUID, VARCHAR, INTEGER, INTEGER, UUID) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.confirm_contribution_upload(UUID, INTEGER, INTEGER, BIGINT, VARCHAR) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.remove_contribution(UUID, UUID, VARCHAR) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.verify_event_access_code(VARCHAR) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 21. ROW LEVEL SECURITY (RLS) POLICIES — ALL TABLES
-- ----------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_access_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_code_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manager_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_recoveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.capacity_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.album_extensions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- 1. Profiles
DROP POLICY IF EXISTS "Users can read own profile" ON public.profiles;
CREATE POLICY "Users can read own profile" ON public.profiles
  FOR SELECT USING (auth.uid() = id);

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile" ON public.profiles
  FOR INSERT WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile" ON public.profiles
  FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- 2. Events
-- Public live or completed events are readable by anyone
DROP POLICY IF EXISTS "Public events readable by all" ON public.events;
CREATE POLICY "Public events readable by all" ON public.events
  FOR SELECT USING (
    visibility = 'public' AND status IN ('live', 'completed')
  );

-- Event owners manage their events
DROP POLICY IF EXISTS "Owners manage their events" ON public.events;
CREATE POLICY "Owners manage their events" ON public.events
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- Managers can read their events
DROP POLICY IF EXISTS "Managers read their events" ON public.events;
CREATE POLICY "Managers read their events" ON public.events
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.event_memberships 
      WHERE event_memberships.event_id = events.id 
        AND event_memberships.user_id = auth.uid()
    )
  );

-- 3. Event Access Codes (Fixes C-2: Prevent bulk anonymous code harvesting)
DROP POLICY IF EXISTS "Active access codes readable for join" ON public.event_access_codes;
DROP POLICY IF EXISTS "No public enumeration of access codes" ON public.event_access_codes;
CREATE POLICY "No public enumeration of access codes" ON public.event_access_codes
  FOR SELECT USING (FALSE);

DROP POLICY IF EXISTS "Owners manage access codes" ON public.event_access_codes;
CREATE POLICY "Owners manage access codes" ON public.event_access_codes
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.events WHERE events.id = event_access_codes.event_id AND events.owner_id = auth.uid())
  );

-- 3.1 Access Code Rate Limits (Internal Throttling Store)
DROP POLICY IF EXISTS "No direct client access to rate limits" ON public.access_code_rate_limits;
CREATE POLICY "No direct client access to rate limits" ON public.access_code_rate_limits
  FOR ALL USING (FALSE);

-- 4. Event Memberships & 5. Manager Permissions
DROP POLICY IF EXISTS "Owners manage memberships" ON public.event_memberships;
CREATE POLICY "Owners manage memberships" ON public.event_memberships
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.events WHERE events.id = event_memberships.event_id AND events.owner_id = auth.uid())
  );

DROP POLICY IF EXISTS "Members read own membership" ON public.event_memberships;
CREATE POLICY "Members read own membership" ON public.event_memberships
  FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Owners manage permissions" ON public.manager_permissions;
CREATE POLICY "Owners manage permissions" ON public.manager_permissions
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.event_memberships em
      JOIN public.events e ON e.id = em.event_id
      WHERE em.id = manager_permissions.membership_id AND e.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Managers read own permissions" ON public.manager_permissions;
CREATE POLICY "Managers read own permissions" ON public.manager_permissions
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.event_memberships em
      WHERE em.id = manager_permissions.membership_id AND em.user_id = auth.uid()
    )
  );

-- 6. Guest Sessions, 7. Guest Recoveries, 8. Access Grants
-- Direct client enumeration blocked; access restricted strictly to service_role or vetted functions
DROP POLICY IF EXISTS "No direct anon enumeration of guest sessions" ON public.guest_sessions;
CREATE POLICY "No direct anon enumeration of guest sessions" ON public.guest_sessions
  FOR SELECT USING (FALSE);

DROP POLICY IF EXISTS "No direct anon access to recoveries" ON public.guest_recoveries;
CREATE POLICY "No direct anon access to recoveries" ON public.guest_recoveries
  FOR SELECT USING (FALSE);

DROP POLICY IF EXISTS "No direct anon access to access grants" ON public.access_grants;
CREATE POLICY "No direct anon access to access grants" ON public.access_grants
  FOR SELECT USING (FALSE);

-- 9. Media Objects (Fixes M-4: Include authorized private-event managers)
DROP POLICY IF EXISTS "Media objects readable for visible events" ON public.media_objects;
CREATE POLICY "Media objects readable for visible events" ON public.media_objects
  FOR SELECT USING (
    is_deleted = FALSE AND (
      EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.id = media_objects.event_id 
          AND (
            (e.visibility = 'public' AND e.status IN ('live', 'completed'))
            OR e.owner_id = auth.uid()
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

-- 10. Contributions
DROP POLICY IF EXISTS "Public can view accepted contributions" ON public.contributions;
CREATE POLICY "Public can view accepted contributions" ON public.contributions
  FOR SELECT USING (
    state = 'accepted' AND EXISTS (
      SELECT 1 FROM public.events 
      WHERE events.id = contributions.event_id 
        AND events.visibility = 'public'
    )
  );

-- TA-1b.1 baseline (D7): DEPLOYED definition adopted as truth. Owner, or
-- member holding can_view_dashboard OR can_view_album (exact deployed qual
-- captured read-only from production pg_policies, 2026-12-25).
DROP POLICY IF EXISTS "Organizers read all event contributions" ON public.contributions;
DROP POLICY IF EXISTS "Organizers read permitted event contributions" ON public.contributions;
CREATE POLICY "Organizers read permitted event contributions" ON public.contributions
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.events
      WHERE events.id = contributions.event_id AND events.owner_id = auth.uid()
    ) OR EXISTS (
      SELECT 1 FROM public.event_memberships em
      JOIN public.manager_permissions mp ON mp.membership_id = em.id
      WHERE em.event_id = contributions.event_id
        AND em.user_id = auth.uid()
        AND (mp.can_view_dashboard = TRUE OR mp.can_view_album = TRUE)
    )
  );

-- Contributions mutations MUST use reserve_contribution_slot and confirm_contribution_upload
DROP POLICY IF EXISTS "Contributions mutated via service role or functions" ON public.contributions;
CREATE POLICY "Contributions mutated via service role or functions" ON public.contributions
  FOR INSERT WITH CHECK (FALSE);

-- 11. Capacity Purchases & 12. Payment Transactions
DROP POLICY IF EXISTS "Organizers read capacity purchases" ON public.capacity_purchases;
CREATE POLICY "Organizers read capacity purchases" ON public.capacity_purchases
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.events WHERE events.id = capacity_purchases.event_id AND events.owner_id = auth.uid()
    ) OR EXISTS (
      SELECT 1 FROM public.event_memberships em
      JOIN public.manager_permissions mp ON mp.membership_id = em.id
      WHERE em.event_id = capacity_purchases.event_id AND em.user_id = auth.uid() AND mp.can_purchase_capacity = TRUE
    )
  );

DROP POLICY IF EXISTS "Organizers read payment transactions" ON public.payment_transactions;
CREATE POLICY "Organizers read payment transactions" ON public.payment_transactions
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.events WHERE events.id = payment_transactions.event_id AND events.owner_id = auth.uid())
  );

-- 13. Album Extensions & 14. Activity Logs
DROP POLICY IF EXISTS "Organizers read album extensions" ON public.album_extensions;
CREATE POLICY "Organizers read album extensions" ON public.album_extensions
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.events WHERE events.id = album_extensions.event_id AND events.owner_id = auth.uid())
  );

DROP POLICY IF EXISTS "Organizers read activity logs" ON public.activity_logs;
CREATE POLICY "Organizers read activity logs" ON public.activity_logs
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.events WHERE events.id = activity_logs.event_id AND events.owner_id = auth.uid()
    ) OR EXISTS (
      SELECT 1 FROM public.event_memberships em
      JOIN public.manager_permissions mp ON mp.membership_id = em.id
      WHERE em.event_id = activity_logs.event_id AND em.user_id = auth.uid() AND mp.can_view_dashboard = TRUE
    )
  );

-- 15. Notifications (Fixes M-5: Accessible to event owners, authorized managers, and guests)
DROP POLICY IF EXISTS "Organizers read notifications" ON public.notifications;
DROP POLICY IF EXISTS "Recipients read their notifications" ON public.notifications;
CREATE POLICY "Recipients read their notifications" ON public.notifications
  FOR SELECT USING (
    -- Event Owner
    (recipient_type = 'organizer' AND EXISTS (
      SELECT 1 FROM public.events WHERE events.id = notifications.event_id AND events.owner_id = auth.uid()
    ))
    -- Authorized Manager
    OR (recipient_type = 'organizer' AND EXISTS (
      SELECT 1 FROM public.event_memberships em
      JOIN public.manager_permissions mp ON mp.membership_id = em.id
      WHERE em.event_id = notifications.event_id 
        AND em.user_id = auth.uid() 
        AND mp.can_view_dashboard = TRUE
    ))
  );

-- ----------------------------------------------------------------------------
-- 22. PRIVATE STORAGE BUCKET & GRANULAR OPERATIONAL POLICIES
-- ----------------------------------------------------------------------------
-- Resolves H-1 & Item 2 & 4:
-- 1. Operational separation (SELECT, INSERT, DELETE) with manager permission verification.
-- 2. Idempotent policy creation: Explicit DROP POLICY IF EXISTS before each CREATE POLICY.
--
-- GUEST STORAGE ARCHITECTURE & SIGNED URLS:
-- - Anonymous guests do NOT authenticate with Supabase Auth (auth.uid() IS NULL).
-- - Anonymous guests possess an event-specific session token validated by the Express server.
-- - Upload Pipeline:
--     1. Guest/Server invokes reserve_contribution_slot() with session token hash.
--     2. Database validates active guest session, locks capacity, and assigns target storage_path.
--     3. Express server (via trusted service_role key) issues a short-lived Signed Upload URL:
--        supabaseClient.storage.from('sonkha-media').createSignedUploadUrl(storage_path)
--     4. Guest uploads media directly to Supabase Storage using the signed URL.
--     5. Guest/Server invokes confirm_contribution_upload(contribution_id).
-- - Download / Viewing Pipeline:
--     1. In public events, accepted photos are readable directly via "Storage read access" RLS.
--     2. In private events, guests request photo access through the Express API (/api/media/:id).
--     3. Express server validates guest session token and event binding, then issues a Signed URL:
--        supabaseClient.storage.from('sonkha-media').createSignedUrl(storage_path, 3600)
--     4. Guest streams/downloads photo via the short-lived signed URL.
-- - Direct Storage RLS boundaries:
--     - Owners and authorized managers authenticate via Supabase JWTs and operate directly via RLS.
--     - Direct client upload requires an existing, unconfirmed pending_upload reservation matching storage_path.
--     - Storage DELETE is strictly prohibited for guests.

-- Ensure private storage bucket exists
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'sonkha-media',
  'sonkha-media',
  false, -- Strictly private
  26214400, -- 25MB maximum per photo
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 26214400,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

-- Drop legacy broad policies
DROP POLICY IF EXISTS "Organizers have full access to event storage" ON storage.objects;
DROP POLICY IF EXISTS "Organizers scoped event storage access" ON storage.objects;
DROP POLICY IF EXISTS "Public can view accepted moment media" ON storage.objects;

-- Drop V3 policies to guarantee 100% idempotent rerunnability
DROP POLICY IF EXISTS "Storage read access" ON storage.objects;
DROP POLICY IF EXISTS "Storage upload access" ON storage.objects;
DROP POLICY IF EXISTS "Storage delete access" ON storage.objects;

-- Storage Policy 1: SELECT (Owner, Authorized Manager, or Public for accepted moments)
CREATE POLICY "Storage read access" ON storage.objects
  FOR SELECT
  USING (
    bucket_id = 'sonkha-media'
    AND (
      -- Event Owner
      EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.id::text = (storage.foldername(storage.objects.name))[2]
          AND e.owner_id = auth.uid()
      )
      -- Event Manager with can_view_album or can_download_photos
      OR EXISTS (
        SELECT 1 FROM public.event_memberships em
        JOIN public.manager_permissions mp ON mp.membership_id = em.id
        WHERE em.event_id::text = (storage.foldername(storage.objects.name))[2]
          AND em.user_id = auth.uid()
          AND (mp.can_view_album = TRUE OR mp.can_download_photos = TRUE)
      )
      -- Public accepted photo in public event
      OR EXISTS (
        SELECT 1 FROM public.contributions c
        JOIN public.events e ON e.id = c.event_id
        WHERE c.storage_path = storage.objects.name
          AND c.state = 'accepted'
          AND e.visibility = 'public'
      )
    )
  );

-- Storage Policy 2: INSERT (Owner, Authorized Manager with can_add_photos, or pre-reserved pending slot)
CREATE POLICY "Storage upload access" ON storage.objects
  FOR INSERT
  WITH CHECK (
    bucket_id = 'sonkha-media'
    AND (storage.foldername(storage.objects.name))[1] = 'events'
    AND (
      -- Event Owner
      EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.id::text = (storage.foldername(storage.objects.name))[2]
          AND e.owner_id = auth.uid()
      )
      -- Event Manager with can_add_photos
      OR EXISTS (
        SELECT 1 FROM public.event_memberships em
        JOIN public.manager_permissions mp ON mp.membership_id = em.id
        WHERE em.event_id::text = (storage.foldername(storage.objects.name))[2]
          AND em.user_id = auth.uid()
          AND mp.can_add_photos = TRUE
      )
      -- Contributor matching verified pending_upload slot reservation
      OR EXISTS (
        SELECT 1 FROM public.contributions c
        WHERE c.storage_path = storage.objects.name
          AND c.state = 'pending_upload'
          AND c.event_id::text = (storage.foldername(storage.objects.name))[2]
      )
    )
  );

-- Storage Policy 3: DELETE (Owner or Authorized Manager with can_remove_photos only)
CREATE POLICY "Storage delete access" ON storage.objects
  FOR DELETE
  USING (
    bucket_id = 'sonkha-media'
    AND (
      -- Event Owner
      EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.id::text = (storage.foldername(storage.objects.name))[2]
          AND e.owner_id = auth.uid()
      )
      -- Event Manager with can_remove_photos
      OR EXISTS (
        SELECT 1 FROM public.event_memberships em
        JOIN public.manager_permissions mp ON mp.membership_id = em.id
        WHERE em.event_id::text = (storage.foldername(storage.objects.name))[2]
          AND em.user_id = auth.uid()
          AND mp.can_remove_photos = TRUE
      )
    )
  );

COMMIT;

-- ============================================================================
-- SONKHA DATABASE SCHEMA & ROW LEVEL SECURITY (RLS) POLICIES — REVISED V2
-- Brand: Sonkha — Gather every moment
-- Target: Supabase PostgreSQL (Fresh application or reconciled schema)
-- File: supabase/migrations/20261029000000_sonkha_revised_schema.sql
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. EXTENSIONS
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 2. CORE HELPER FUNCTIONS & TRIGGERS
-- ----------------------------------------------------------------------------
-- Automatic updated_at synchronization
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = timezone('utc'::text, now());
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ----------------------------------------------------------------------------
-- 3. PROFILES (Registered Host & Organizer Users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT,
  phone_number TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. EVENTS (Lifecycle, Quota, Expiry, and Primary Access Code)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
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
    
  -- Primary human-readable access code (e.g., "KAFUE-4821")
  -- Canonical column reconciled with application data model
  access_code VARCHAR(32) NOT NULL UNIQUE,

  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

DROP TRIGGER IF EXISTS trg_events_updated_at ON events;
CREATE TRIGGER trg_events_updated_at
  BEFORE UPDATE ON events
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. EVENT ACCESS CODES (Multi-Code & Code-Rotation Table)
-- ----------------------------------------------------------------------------
-- Houses auxiliary codes, table-specific codes, or rotation history
CREATE TABLE IF NOT EXISTS event_access_codes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  rate_limit_counter INTEGER NOT NULL DEFAULT 0,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 6. EVENT MEMBERSHIPS (Delegated Managers & Co-Hosts)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS event_memberships (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role VARCHAR(16) NOT NULL DEFAULT 'manager' CHECK (role IN ('owner', 'manager')),
  invited_by UUID REFERENCES profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE(event_id, user_id)
);

-- ----------------------------------------------------------------------------
-- 7. MANAGER PERMISSIONS (Granular Capability Flags)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS manager_permissions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  membership_id UUID NOT NULL REFERENCES event_memberships(id) ON DELETE CASCADE UNIQUE,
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

DROP TRIGGER IF EXISTS trg_manager_permissions_updated_at ON manager_permissions;
CREATE TRIGGER trg_manager_permissions_updated_at
  BEFORE UPDATE ON manager_permissions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. GUEST SESSIONS (Event-Bound Anonymous Participation)
-- ----------------------------------------------------------------------------
-- Note: Raw session tokens are never stored; only sha256 token hashes
CREATE TABLE IF NOT EXISTS guest_sessions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  session_token_hash VARCHAR(128) NOT NULL UNIQUE,
  display_name VARCHAR(64) DEFAULT 'Guest',
  phone_number_hash VARCHAR(128),
  is_verified BOOLEAN NOT NULL DEFAULT false,
  device_fingerprint VARCHAR(128),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 9. GUEST RECOVERIES (Phone Hash + OTP for Multi-Device Continuity)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS guest_recoveries (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  phone_number_hash VARCHAR(128) NOT NULL,
  otp_hash VARCHAR(128) NOT NULL,
  attempts_count INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 10. ACCESS GRANTS (Private Event Invitations & Token Links)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS access_grants (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  grant_token_hash VARCHAR(128) NOT NULL UNIQUE,
  max_uses INTEGER DEFAULT 1,
  current_uses INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 11. MEDIA OBJECTS (Catalog of Finalized Storage Assets)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS media_objects (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  mime_type VARCHAR(64) NOT NULL,
  byte_size BIGINT NOT NULL CHECK (byte_size > 0),
  width INTEGER,
  height INTEGER,
  thumbnail_path TEXT,
  checksum_sha256 VARCHAR(64),
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 12. CONTRIBUTIONS (Atomic Slot Reservation & Contribution Lifecycle)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contributions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  guest_session_id UUID REFERENCES guest_sessions(id) ON DELETE SET NULL,
  user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  media_object_id UUID REFERENCES media_objects(id) ON DELETE CASCADE,
  idempotency_key VARCHAR(128) NOT NULL,
  state VARCHAR(32) NOT NULL DEFAULT 'pending_upload' 
    CHECK (state IN ('pending_upload', 'accepted', 'rejected', 'deleted')),
  contributor_role VARCHAR(16) NOT NULL DEFAULT 'guest' CHECK (contributor_role IN ('guest', 'manager', 'owner')),
  
  -- Denormalized contribution attributes for fast query performance and pre-upload reservation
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE(event_id, idempotency_key)
);

-- ----------------------------------------------------------------------------
-- 13. CAPACITY PURCHASES (Packs & Commercial Allocations)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS capacity_purchases (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  purchased_by_user_id UUID REFERENCES profiles(id),
  purchaser_name VARCHAR(128),
  capacity_units INTEGER NOT NULL CHECK (capacity_units > 0),
  amount_paid DECIMAL(10,2) NOT NULL CHECK (amount_paid >= 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'ZMW',
  status VARCHAR(24) NOT NULL DEFAULT 'pending' 
    CHECK (status IN ('pending', 'completed', 'failed', 'refunded')),
  provider VARCHAR(32) NOT NULL DEFAULT 'momo_sandbox',
  provider_reference VARCHAR(128) UNIQUE,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 14. PAYMENT TRANSACTIONS (Auditable Mobile Money / Card Ledger)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_transactions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  capacity_purchase_id UUID REFERENCES capacity_purchases(id) ON DELETE SET NULL,
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  payer_phone_masked VARCHAR(32),
  payer_email TEXT,
  amount DECIMAL(10,2) NOT NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'ZMW',
  channel VARCHAR(32) NOT NULL, -- 'mtn_momo', 'airtel_money', 'card', 'test_sandbox'
  provider_tx_id VARCHAR(128) UNIQUE,
  status VARCHAR(24) NOT NULL CHECK (status IN ('pending', 'successful', 'failed', 'cancelled')),
  raw_response JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 15. ALBUM EXTENSIONS (Auditable Duration Increases)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS album_extensions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  extended_by UUID NOT NULL REFERENCES profiles(id),
  days_added INTEGER NOT NULL CHECK (days_added > 0),
  previous_expires_at TIMESTAMPTZ NOT NULL,
  new_expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 16. ACTIVITY LOGS (Auditable Event Action History)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS activity_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  actor_id UUID,
  actor_role VARCHAR(16) NOT NULL, -- 'owner', 'manager', 'guest', 'system'
  actor_name VARCHAR(128) NOT NULL DEFAULT 'System',
  action VARCHAR(64) NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 17. NOTIFICATIONS (Organizer & Guest In-App Notifications)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  recipient_type VARCHAR(16) NOT NULL DEFAULT 'organizer' CHECK (recipient_type IN ('organizer', 'guest_session', 'all')),
  guest_session_id UUID REFERENCES guest_sessions(id) ON DELETE CASCADE,
  title VARCHAR(128) NOT NULL,
  message TEXT NOT NULL,
  category VARCHAR(32) NOT NULL, -- 'capacity', 'event_status', 'contribution', 'expiry'
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 18. PERFORMANCE & INTEGRITY INDEXES
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_events_status ON events(status, album_status);
CREATE INDEX IF NOT EXISTS idx_events_access_code ON events(access_code);
CREATE INDEX IF NOT EXISTS idx_event_access_codes_event ON event_access_codes(event_id);
CREATE INDEX IF NOT EXISTS idx_contributions_event_state ON contributions(event_id, state);
CREATE INDEX IF NOT EXISTS idx_contributions_guest_session ON contributions(guest_session_id, state);
CREATE INDEX IF NOT EXISTS idx_contributions_accepted_timeline ON contributions(event_id, accepted_at DESC) WHERE state = 'accepted';
CREATE INDEX IF NOT EXISTS idx_guest_sessions_event ON guest_sessions(event_id);
CREATE INDEX IF NOT EXISTS idx_guest_sessions_token_hash ON guest_sessions(session_token_hash);
CREATE INDEX IF NOT EXISTS idx_activity_logs_event ON activity_logs(event_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(event_id, recipient_type, guest_session_id, is_read);

-- ----------------------------------------------------------------------------
-- 19. ATOMIC CAPACITY & CONTRIBUTION STORED PROCEDURES
-- ----------------------------------------------------------------------------

-- A. Atomic Slot Reservation (concurrency-safe, row-locked, role-verified)
CREATE OR REPLACE FUNCTION reserve_contribution_slot(
  p_event_id UUID,
  p_idempotency_key VARCHAR,
  p_file_name TEXT,
  p_mime_type VARCHAR,
  p_byte_size BIGINT,
  p_caption TEXT DEFAULT NULL,
  p_guest_session_id UUID DEFAULT NULL,
  p_width INTEGER DEFAULT NULL,
  p_height INTEGER DEFAULT NULL,
  p_client_user_id UUID DEFAULT NULL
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
AS $$
DECLARE
  v_event events%ROWTYPE;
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
BEGIN
  -- 1. Concurrency control: Row-lock the event record to serialize capacity claims
  SELECT * INTO v_event FROM events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::UUID, FALSE, NULL::VARCHAR, NULL::TEXT, 'EVENT_NOT_FOUND', FALSE;
    RETURN;
  END IF;

  -- 2. Lifecycle Checks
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

  -- 3. Idempotency Check: Return existing record if already reserved/uploaded
  SELECT id, contributions.state, contributions.storage_path 
  INTO v_existing_id, v_existing_state, v_existing_path
  FROM contributions
  WHERE event_id = p_event_id AND idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN QUERY SELECT v_existing_id, TRUE, v_existing_state, v_existing_path, NULL::TEXT, TRUE;
    RETURN;
  END IF;

  -- 4. Establish Authoritative Role (NEVER trust client role assertion)
  -- Check if caller is authenticated owner
  IF auth.uid() IS NOT NULL AND auth.uid() = v_event.owner_id THEN
    v_effective_role := 'owner';
    v_effective_user_id := auth.uid();
    SELECT COALESCE(full_name, 'Event Host') INTO v_contributor_name FROM profiles WHERE id = auth.uid();
  -- Check if caller is authenticated manager
  ELSIF auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM event_memberships WHERE event_id = p_event_id AND user_id = auth.uid() AND role = 'manager'
  ) THEN
    v_effective_role := 'manager';
    v_effective_user_id := auth.uid();
    SELECT COALESCE(full_name, 'Event Manager') INTO v_contributor_name FROM profiles WHERE id = auth.uid();
  -- Trusted server service_role invocation with explicit host user ID
  ELSIF p_client_user_id IS NOT NULL AND p_client_user_id = v_event.owner_id THEN
    v_effective_role := 'owner';
    v_effective_user_id := p_client_user_id;
    SELECT COALESCE(full_name, 'Event Host') INTO v_contributor_name FROM profiles WHERE id = p_client_user_id;
  -- Default to guest role with session validation
  ELSE
    v_effective_role := 'guest';
    IF p_guest_session_id IS NOT NULL THEN
      SELECT id, display_name INTO v_effective_session_id, v_contributor_name 
      FROM guest_sessions 
      WHERE id = p_guest_session_id AND event_id = p_event_id;
    END IF;
    IF v_effective_session_id IS NULL THEN
      v_contributor_name := 'Guest';
    END IF;
  END IF;

  -- 5. Release stale pending uploads (>15 min) for this event before quota evaluation
  UPDATE contributions
  SET state = 'rejected', deleted_at = timezone('utc'::text, now())
  WHERE event_id = p_event_id 
    AND state = 'pending_upload' 
    AND created_at < (timezone('utc'::text, now()) - INTERVAL '15 minutes');

  -- 6. Evaluate Guest Personal Quota (Guests only)
  IF v_effective_role = 'guest' AND v_effective_session_id IS NOT NULL THEN
    SELECT COUNT(*) INTO v_guest_reserved
    FROM contributions
    WHERE event_id = p_event_id 
      AND guest_session_id = v_effective_session_id 
      AND contributor_role = 'guest'
      AND state IN ('accepted', 'pending_upload');

    IF v_guest_reserved >= v_event.max_contributions_per_guest THEN
      RETURN QUERY SELECT NULL::UUID, FALSE, NULL::VARCHAR, NULL::TEXT, 'GUEST_LIMIT_REACHED', FALSE;
      RETURN;
    END IF;
  END IF;

  -- 7. Evaluate Event Hard Capacity + Buffer
  SELECT COUNT(*) INTO v_total_reserved
  FROM contributions
  WHERE event_id = p_event_id AND state IN ('accepted', 'pending_upload');

  IF v_total_reserved >= (v_event.hard_capacity + v_event.overflow_buffer) THEN
    RETURN QUERY SELECT NULL::UUID, FALSE, NULL::VARCHAR, NULL::TEXT, 'ALBUM_CAPACITY_EXHAUSTED', FALSE;
    RETURN;
  END IF;

  -- 8. Reserve Slot in contributions table
  v_new_id := gen_random_uuid();
  v_sanitized_name := regexp_replace(COALESCE(p_file_name, 'photo.jpg'), '[^a-zA-Z0-9._-]', '_', 'g');
  v_target_path := 'events/' || p_event_id::text || '/' || v_new_id::text || '_' || v_sanitized_name;

  INSERT INTO contributions (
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
    COALESCE(v_contributor_name, 'Guest'),
    v_target_path,
    p_file_name,
    COALESCE(p_mime_type, 'image/jpeg'),
    COALESCE(p_byte_size, 1),
    p_width,
    p_height,
    p_caption,
    timezone('utc'::text, now())
  );

  RETURN QUERY SELECT v_new_id, TRUE, 'pending_upload'::VARCHAR, v_target_path, NULL::TEXT, FALSE;
END;
$$;

-- B. Atomic Upload Confirmation
CREATE OR REPLACE FUNCTION confirm_contribution_upload(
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
  media_object_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_contrib contributions%ROWTYPE;
  v_media_id UUID;
BEGIN
  SELECT * INTO v_contrib FROM contributions WHERE id = p_contribution_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, NULL::VARCHAR, NULL::TIMESTAMPTZ, NULL::UUID;
    RETURN;
  END IF;

  -- Idempotent check
  IF v_contrib.state = 'accepted' THEN
    RETURN QUERY SELECT TRUE, v_contrib.id, v_contrib.state, v_contrib.accepted_at, v_contrib.media_object_id;
    RETURN;
  END IF;

  -- Create media_objects record
  v_media_id := gen_random_uuid();
  INSERT INTO media_objects (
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
    COALESCE(p_byte_size, v_contrib.byte_size),
    COALESCE(p_width, v_contrib.width),
    COALESCE(p_height, v_contrib.height),
    p_checksum_sha256,
    timezone('utc'::text, now())
  )
  ON CONFLICT (storage_path) DO UPDATE SET
    width = EXCLUDED.width,
    height = EXCLUDED.height
  RETURNING id INTO v_media_id;

  -- Transition contribution to accepted
  UPDATE contributions SET
    state = 'accepted',
    media_object_id = v_media_id,
    width = COALESCE(p_width, v_contrib.width),
    height = COALESCE(p_height, v_contrib.height),
    byte_size = COALESCE(p_byte_size, v_contrib.byte_size),
    accepted_at = timezone('utc'::text, now())
  WHERE id = p_contribution_id
  RETURNING * INTO v_contrib;

  RETURN QUERY SELECT TRUE, v_contrib.id, v_contrib.state, v_contrib.accepted_at, v_media_id;
END;
$$;

-- C. Atomic Contribution Removal (Releases Quota Immediately)
CREATE OR REPLACE FUNCTION remove_contribution(
  p_contribution_id UUID,
  p_guest_session_id UUID DEFAULT NULL,
  p_caller_user_id UUID DEFAULT NULL
)
RETURNS TABLE(
  success BOOLEAN,
  message TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_contrib contributions%ROWTYPE;
  v_event events%ROWTYPE;
  v_is_authorized BOOLEAN := FALSE;
  v_actor_role VARCHAR(16) := 'guest';
BEGIN
  SELECT * INTO v_contrib FROM contributions WHERE id = p_contribution_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 'Contribution not found';
    RETURN;
  END IF;

  SELECT * INTO v_event FROM events WHERE id = v_contrib.event_id;

  -- Check organizer authorization
  IF (auth.uid() IS NOT NULL AND auth.uid() = v_event.owner_id) 
     OR (p_caller_user_id IS NOT NULL AND p_caller_user_id = v_event.owner_id) THEN
    v_is_authorized := TRUE;
    v_actor_role := 'owner';
  ELSIF (auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM event_memberships WHERE event_id = v_contrib.event_id AND user_id = auth.uid()
  )) OR (p_caller_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM event_memberships WHERE event_id = v_contrib.event_id AND user_id = p_caller_user_id
  )) THEN
    v_is_authorized := TRUE;
    v_actor_role := 'manager';
  -- Check guest ownership
  ELSIF p_guest_session_id IS NOT NULL AND v_contrib.guest_session_id = p_guest_session_id THEN
    v_is_authorized := TRUE;
    v_actor_role := 'guest';
  END IF;

  IF NOT v_is_authorized THEN
    RETURN QUERY SELECT FALSE, 'Not authorized to remove this photo';
    RETURN;
  END IF;

  -- Mark contribution deleted
  UPDATE contributions SET
    state = 'deleted',
    deleted_at = timezone('utc'::text, now()),
    deleted_by_role = v_actor_role
  WHERE id = p_contribution_id;

  -- Mark media object deleted if exists
  IF v_contrib.media_object_id IS NOT NULL THEN
    UPDATE media_objects SET is_deleted = TRUE WHERE id = v_contrib.media_object_id;
  END IF;

  -- Record audit log if removed by organizer
  IF v_actor_role IN ('owner', 'manager') THEN
    INSERT INTO activity_logs (
      event_id,
      actor_id,
      actor_role,
      actor_name,
      action,
      metadata,
      created_at
    ) VALUES (
      v_contrib.event_id,
      COALESCE(auth.uid(), p_caller_user_id),
      v_actor_role,
      CASE WHEN v_actor_role = 'owner' THEN 'Event Owner' ELSE 'Event Manager' END,
      'contribution_removed_by_organizer',
      jsonb_build_object('contribution_id', v_contrib.id, 'contributor_name', v_contrib.contributor_name),
      timezone('utc'::text, now())
    );

    IF v_contrib.guest_session_id IS NOT NULL THEN
      INSERT INTO notifications (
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
        timezone('utc'::text, now())
      );
    END IF;
  END IF;

  RETURN QUERY SELECT TRUE, 'Photo removed and quota slot released';
END;
$$;

-- ----------------------------------------------------------------------------
-- 20. ROW LEVEL SECURITY (RLS) POLICIES — ALL TABLES
-- ----------------------------------------------------------------------------

-- Enable RLS across every single application table
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_access_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE manager_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE guest_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE guest_recoveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE capacity_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE album_extensions ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

-- 1. Profiles
DROP POLICY IF EXISTS "Users can read own profile" ON profiles;
CREATE POLICY "Users can read own profile" ON profiles
  FOR SELECT USING (auth.uid() = id);

DROP POLICY IF EXISTS "Users can insert own profile" ON profiles;
CREATE POLICY "Users can insert own profile" ON profiles
  FOR INSERT WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update own profile" ON profiles;
CREATE POLICY "Users can update own profile" ON profiles
  FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- 2. Events
-- Public live or completed events are readable by anyone (guests & hosts)
DROP POLICY IF EXISTS "Public events readable by all" ON events;
CREATE POLICY "Public events readable by all" ON events
  FOR SELECT USING (
    visibility = 'public' AND status IN ('live', 'completed')
  );

-- Event owners have full access to their events
DROP POLICY IF EXISTS "Owners manage their events" ON events;
CREATE POLICY "Owners manage their events" ON events
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- Managers can read events they co-manage
DROP POLICY IF EXISTS "Managers read their events" ON events;
CREATE POLICY "Managers read their events" ON events
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM event_memberships 
      WHERE event_memberships.event_id = events.id 
        AND event_memberships.user_id = auth.uid()
    )
  );

-- 3. Event Access Codes
-- Anyone can query active codes to validate pin or code entry
DROP POLICY IF EXISTS "Active access codes readable for join" ON event_access_codes;
CREATE POLICY "Active access codes readable for join" ON event_access_codes
  FOR SELECT USING (is_active = TRUE);

-- Only owners can manage access codes
DROP POLICY IF EXISTS "Owners manage access codes" ON event_access_codes;
CREATE POLICY "Owners manage access codes" ON event_access_codes
  FOR ALL USING (
    EXISTS (SELECT 1 FROM events WHERE events.id = event_access_codes.event_id AND events.owner_id = auth.uid())
  );

-- 4. Event Memberships & 5. Manager Permissions
DROP POLICY IF EXISTS "Owners manage memberships" ON event_memberships;
CREATE POLICY "Owners manage memberships" ON event_memberships
  FOR ALL USING (
    EXISTS (SELECT 1 FROM events WHERE events.id = event_memberships.event_id AND events.owner_id = auth.uid())
  );

DROP POLICY IF EXISTS "Members read own membership" ON event_memberships;
CREATE POLICY "Members read own membership" ON event_memberships
  FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Owners manage permissions" ON manager_permissions;
CREATE POLICY "Owners manage permissions" ON manager_permissions
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM event_memberships em
      JOIN events e ON e.id = em.event_id
      WHERE em.id = manager_permissions.membership_id AND e.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Managers read own permissions" ON manager_permissions;
CREATE POLICY "Managers read own permissions" ON manager_permissions
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM event_memberships em
      WHERE em.id = manager_permissions.membership_id AND em.user_id = auth.uid()
    )
  );

-- 6. Guest Sessions & 7. Guest Recoveries & 8. Access Grants
-- Sensitive token hashes: PostgREST direct client queries are restricted; server access via service_role
DROP POLICY IF EXISTS "No direct anon enumeration of guest sessions" ON guest_sessions;
CREATE POLICY "No direct anon enumeration of guest sessions" ON guest_sessions
  FOR SELECT USING (FALSE);

DROP POLICY IF EXISTS "No direct anon access to recoveries" ON guest_recoveries;
CREATE POLICY "No direct anon access to recoveries" ON guest_recoveries
  FOR SELECT USING (FALSE);

DROP POLICY IF EXISTS "No direct anon access to access grants" ON access_grants;
CREATE POLICY "No direct anon access to access grants" ON access_grants
  FOR SELECT USING (FALSE);

-- 9. Media Objects
DROP POLICY IF EXISTS "Media objects readable for visible events" ON media_objects;
CREATE POLICY "Media objects readable for visible events" ON media_objects
  FOR SELECT USING (
    is_deleted = FALSE AND (
      EXISTS (
        SELECT 1 FROM events 
        WHERE events.id = media_objects.event_id 
          AND (events.visibility = 'public' OR events.owner_id = auth.uid())
      )
    )
  );

-- 10. Contributions
-- Public accepted moments in public events (live or completed) are readable by everyone
DROP POLICY IF EXISTS "Public can view accepted contributions" ON contributions;
CREATE POLICY "Public can view accepted contributions" ON contributions
  FOR SELECT USING (
    state = 'accepted' AND EXISTS (
      SELECT 1 FROM events 
      WHERE events.id = contributions.event_id 
        AND events.visibility = 'public'
    )
  );

-- Owners and delegated managers can view all contribution states for moderation
DROP POLICY IF EXISTS "Organizers read all event contributions" ON contributions;
CREATE POLICY "Organizers read all event contributions" ON contributions
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM events 
      WHERE events.id = contributions.event_id AND events.owner_id = auth.uid()
    ) OR EXISTS (
      SELECT 1 FROM event_memberships 
      WHERE event_memberships.event_id = contributions.event_id AND event_memberships.user_id = auth.uid()
    )
  );

-- Direct INSERTs/UPDATEs on contributions must flow through reserve/confirm functions or service_role
DROP POLICY IF EXISTS "Contributions mutated via service role or functions" ON contributions;
CREATE POLICY "Contributions mutated via service role or functions" ON contributions
  FOR INSERT WITH CHECK (FALSE);

-- 11. Capacity Purchases & 12. Payment Transactions
DROP POLICY IF EXISTS "Organizers read capacity purchases" ON capacity_purchases;
CREATE POLICY "Organizers read capacity purchases" ON capacity_purchases
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM events WHERE events.id = capacity_purchases.event_id AND events.owner_id = auth.uid())
  );

DROP POLICY IF EXISTS "Organizers read payment transactions" ON payment_transactions;
CREATE POLICY "Organizers read payment transactions" ON payment_transactions
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM events WHERE events.id = payment_transactions.event_id AND events.owner_id = auth.uid())
  );

-- 13. Album Extensions & 14. Activity Logs
DROP POLICY IF EXISTS "Organizers read album extensions" ON album_extensions;
CREATE POLICY "Organizers read album extensions" ON album_extensions
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM events WHERE events.id = album_extensions.event_id AND events.owner_id = auth.uid())
  );

DROP POLICY IF EXISTS "Organizers read activity logs" ON activity_logs;
CREATE POLICY "Organizers read activity logs" ON activity_logs
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM events WHERE events.id = activity_logs.event_id AND events.owner_id = auth.uid())
  );

-- 15. Notifications
DROP POLICY IF EXISTS "Organizers read notifications" ON notifications;
CREATE POLICY "Organizers read notifications" ON notifications
  FOR SELECT USING (
    recipient_type = 'organizer' AND EXISTS (
      SELECT 1 FROM events WHERE events.id = notifications.event_id AND events.owner_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 21. PRIVATE STORAGE BUCKET & EVENT-SCOPED ACCESS POLICIES
-- ----------------------------------------------------------------------------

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

-- Policy A: Event Owners and Managers have read/write access ONLY to their own event folder: 'events/<event_id>/...'
DROP POLICY IF EXISTS "Organizers scoped event storage access" ON storage.objects;
CREATE POLICY "Organizers scoped event storage access" ON storage.objects
  FOR ALL
  USING (
    bucket_id = 'sonkha-media'
    AND (SELECT auth.uid()) IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM events 
        WHERE events.id::text = (storage.foldername(name))[2]
          AND events.owner_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM event_memberships em
        WHERE em.event_id::text = (storage.foldername(name))[2]
          AND em.user_id = auth.uid()
      )
    )
  )
  WITH CHECK (
    bucket_id = 'sonkha-media'
    AND (SELECT auth.uid()) IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM events 
        WHERE events.id::text = (storage.foldername(name))[2]
          AND events.owner_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM event_memberships em
        WHERE em.event_id::text = (storage.foldername(name))[2]
          AND em.user_id = auth.uid()
      )
    )
  );

-- Policy B: Public can view accepted moments from public events
DROP POLICY IF EXISTS "Public can view accepted moment media" ON storage.objects;
CREATE POLICY "Public can view accepted moment media" ON storage.objects
  FOR SELECT
  USING (
    bucket_id = 'sonkha-media'
    AND EXISTS (
      SELECT 1 FROM contributions c
      JOIN events e ON e.id = c.event_id
      WHERE c.storage_path = storage.objects.name
        AND c.state = 'accepted'
        AND e.visibility = 'public'
    )
  );

-- ============================================================================
-- SONKHA DATABASE SCHEMA & ROW LEVEL SECURITY (RLS) POLICIES
-- Brand: Sonkha — Gather every moment
-- ============================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. PROFILES (Registered Users)
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT,
  phone_number TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 2. EVENTS
-- Lifecycle: 'draft', 'live', 'completed'
-- Visibility: 'public', 'private'
-- Album Status: 'active', 'expired'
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
  grace_period_days INTEGER NOT NULL DEFAULT 30,
  
  -- Capacity configuration
  hard_capacity INTEGER NOT NULL DEFAULT 5000 CHECK (hard_capacity > 0),
  overflow_buffer INTEGER NOT NULL DEFAULT 500 CHECK (overflow_buffer >= 0),
  max_contributions_per_guest INTEGER NOT NULL DEFAULT 20 CHECK (max_contributions_per_guest > 0),
  
  -- Purchasing rules: 'owner_only', 'all_managers', 'owner_and_selected'
  capacity_purchase_policy VARCHAR(32) NOT NULL DEFAULT 'owner_and_selected' 
    CHECK (capacity_purchase_policy IN ('owner_only', 'all_managers', 'owner_and_selected')),
    
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 3. EVENT ACCESS CODES (Unique human-readable alphanumeric code, e.g. "LUSAKA-7824")
CREATE TABLE IF NOT EXISTS event_access_codes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  rate_limit_counter INTEGER NOT NULL DEFAULT 0,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 4. EVENT MEMBERSHIPS (Registered users appointed as managers or co-organizers)
CREATE TABLE IF NOT EXISTS event_memberships (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role VARCHAR(16) NOT NULL DEFAULT 'manager' CHECK (role IN ('owner', 'manager')),
  invited_by UUID REFERENCES profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE(event_id, user_id)
);

-- 5. MANAGER PERMISSIONS (Granular capabilities per manager)
CREATE TABLE IF NOT EXISTS manager_permissions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  membership_id UUID NOT NULL REFERENCES event_memberships(id) ON DELETE CASCADE,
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
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE(membership_id)
);

-- 6. GUEST SESSIONS (Event-bound, lightweight sessions without accounts)
CREATE TABLE IF NOT EXISTS guest_sessions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  session_token_hash VARCHAR(128) NOT NULL UNIQUE,
  display_name VARCHAR(64) DEFAULT 'Guest',
  phone_number_hash VARCHAR(128), -- Protected phone number representation
  is_verified BOOLEAN NOT NULL DEFAULT false,
  device_fingerprint VARCHAR(128),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 7. GUEST RECOVERIES (For optional OTP phone recovery)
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

-- 8. INVITATIONS & ACCESS GRANTS (For private event access control)
CREATE TABLE IF NOT EXISTS access_grants (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  grant_token_hash VARCHAR(128) NOT NULL UNIQUE,
  max_uses INTEGER DEFAULT 1,
  current_uses INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 9. MEDIA OBJECTS (Storage objects reference and lifecycle)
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

-- 10. CONTRIBUTIONS (Atomic capacity tracking & lifecycle)
-- State: 'pending_upload', 'accepted', 'rejected', 'deleted'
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
  caption VARCHAR(280),
  accepted_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  deleted_by_role VARCHAR(16),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE(event_id, idempotency_key)
);

-- 11. CAPACITY PURCHASES & PACKS
CREATE TABLE IF NOT EXISTS capacity_purchases (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  purchased_by_user_id UUID REFERENCES profiles(id),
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

-- 12. PAYMENT TRANSACTIONS (Auditable payment records)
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

-- 13. ALBUM EXTENSIONS (Auditable duration extensions)
CREATE TABLE IF NOT EXISTS album_extensions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  extended_by UUID NOT NULL REFERENCES profiles(id),
  days_added INTEGER NOT NULL CHECK (days_added > 0),
  previous_expires_at TIMESTAMPTZ NOT NULL,
  new_expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 14. ACTIVITY LOGS (Auditable server-confirmed events)
CREATE TABLE IF NOT EXISTS activity_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  actor_id UUID,
  actor_role VARCHAR(16) NOT NULL, -- 'owner', 'manager', 'guest', 'system'
  action VARCHAR(64) NOT NULL,     -- 'event_opened', 'event_completed', 'capacity_purchased', etc.
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 15. NOTIFICATIONS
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

-- ============================================================================
-- INDEXES FOR HIGH-THROUGHPUT & LOW-LATENCY QUERIES
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_events_status ON events(status, album_status);
CREATE INDEX IF NOT EXISTS idx_event_access_codes_code ON event_access_codes(code);
CREATE INDEX IF NOT EXISTS idx_contributions_event_state ON contributions(event_id, state);
CREATE INDEX IF NOT EXISTS idx_contributions_guest_session ON contributions(guest_session_id, state);
CREATE INDEX IF NOT EXISTS idx_guest_sessions_event ON guest_sessions(event_id);
CREATE INDEX IF NOT EXISTS idx_activity_logs_event ON activity_logs(event_id, created_at DESC);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_access_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE manager_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE guest_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE capacity_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE album_extensions ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

-- Profiles: Users can view their own profile and update it
CREATE POLICY "Users can read own profile" ON profiles
  FOR SELECT USING (auth.uid() = id);

CREATE POLICY "Users can update own profile" ON profiles
  FOR UPDATE USING (auth.uid() = id);

-- Events: Public events can be read by anyone; private events restricted to members or authorized guests
CREATE POLICY "Public live/completed events are readable" ON events
  FOR SELECT USING (visibility = 'public' AND status IN ('live', 'completed'));

CREATE POLICY "Owners can perform all actions on events" ON events
  FOR ALL USING (auth.uid() = owner_id);

CREATE POLICY "Managers can read their events" ON events
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM event_memberships
      WHERE event_memberships.event_id = events.id
      AND event_memberships.user_id = auth.uid()
    )
  );

-- Contributions: Public readable for live/active events, owners/managers can moderate
CREATE POLICY "Public can view accepted contributions of public events" ON contributions
  FOR SELECT USING (
    state = 'accepted' AND EXISTS (
      SELECT 1 FROM events
      WHERE events.id = contributions.event_id
      AND events.visibility = 'public'
    )
  );

CREATE POLICY "Owners and managers can read all event contributions" ON contributions
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM events WHERE events.id = contributions.event_id AND events.owner_id = auth.uid()
    ) OR EXISTS (
      SELECT 1 FROM event_memberships WHERE event_memberships.event_id = contributions.event_id AND event_memberships.user_id = auth.uid()
    )
  );

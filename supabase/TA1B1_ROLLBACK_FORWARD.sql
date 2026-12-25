-- ============================================================================
-- SONKHA -- TA-1b.1 FORWARD-MIGRATION ROLLBACK (exact reverse SQL)
-- File: supabase/TA1B1_ROLLBACK_FORWARD.sql  (deliberately OUTSIDE
--       supabase/migrations/ so tooling can never mistake it for a forward
--       migration. Do NOT copy into migrations/.)
-- Reverses: 20261225000001_ta1b1_forward_hardening.sql ONLY (steps F1-F9,
-- in reverse order R9-R1). The baseline migration remains applied.
-- Base: authored against bundle commit 9450946 (base 47983f8).
--
-- *** FOUNDER-APPROVED EXECUTION ONLY. THIS FILE HAS NOT BEEN RUN. ***
-- *** Grammar-validated only (PostgreSQL parser); never executed.    ***
--
-- LOSS WARNINGS (full analysis: TA1B1_MAPPING_AND_ROLLBACK.md section 4):
--  * R6/R5/R4 DROP TABLE destroys rate_limits counters, ALL live organizer
--    sessions (forced re-authentication), and recovery lockout state.
--  * R3/R2 DROP COLUMN destroys guest_sessions.expires_at values and
--    guest_recoveries uses/requesting_session_id history. Reversal of F2
--    reopens Task 15 F-1/F-2 if any per-requester writer exists (none at
--    bundle time; B.4 would be that writer).
--  * R9/R8/R7 restore the baseline (pre-hardening) security posture:
--    anon/authenticated table+EXECUTE access and public-read policies
--    return. This is a privacy/security regression by design of rollback.
--
-- STATE THAT CANNOT BE EXACTLY RECONSTRUCTED (documented, not hidden):
--  1. Bit-exact pre-forward ACL privilege letters. Staging tables carried
--     platform-assigned default grants (Task 24: anon/authenticated/
--     service_role, limited letter set) before F9. R9 restores GRANT ALL
--     to anon/authenticated and RETAINS service_role ALL (a superset of
--     baseline for the trusted server role). If bit-exact ACL rollback is
--     ever required, capture pg_class.relacl + pg_default_acl BEFORE
--     applying the forward migration.
--  2. Pre-F9 default-privileges template detail (incl. whether PUBLIC ever
--     held an entry). R9 mirrors F9's changes for anon/authenticated/
--     service_role and deliberately does NOT create a PUBLIC entry
--     (F9's REVOKE FROM PUBLIC was precautionary). The platform ensure_rls
--     mechanism may apply its own grants to future tables regardless.
--  3. Any data destroyed by R6/R5/R4/R3/R2 (see LOSS WARNINGS).
--  4. Migration-history bookkeeping: if applied via Supabase CLI, the
--     history row is NOT removed by this SQL; reconcile via the same
--     apply route (migration repair) under founder supervision.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- R9 (reverses F9): restore table grants + default privileges posture
-- service_role grants are intentionally retained (see note 1 above);
-- PUBLIC is intentionally NOT re-granted (see note 2 above).
-- ----------------------------------------------------------------------------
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
  TO anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON TABLES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM service_role;

-- ----------------------------------------------------------------------------
-- R8 (reverses F8): restore baseline EXECUTE grants (baseline section 20:
-- REVOKE ALL FROM PUBLIC, then GRANT to anon, authenticated, service_role;
-- service_role already holds EXECUTE from F8 and keeps it; PUBLIC stays
-- revoked exactly as in baseline).
-- ----------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.reserve_contribution_slot(UUID, VARCHAR, TEXT, VARCHAR, BIGINT, TEXT, UUID, VARCHAR, INTEGER, INTEGER, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_contribution_upload(UUID, INTEGER, INTEGER, BIGINT, VARCHAR) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remove_contribution(UUID, UUID, VARCHAR) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_event_access_code(VARCHAR) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- R7 (reverses F7): restore baseline policies, exact baseline definitions
-- ----------------------------------------------------------------------------

-- R7a: restore "Public events readable by all" (baseline section 21)
CREATE POLICY "Public events readable by all" ON public.events
  FOR SELECT USING (
    visibility = 'public' AND status IN ('live', 'completed')
  );

-- R7b: restore "Public can view accepted contributions" (baseline section 21)
CREATE POLICY "Public can view accepted contributions" ON public.contributions
  FOR SELECT USING (
    state = 'accepted' AND EXISTS (
      SELECT 1 FROM public.events
      WHERE events.id = contributions.event_id
        AND events.visibility = 'public'
    )
  );

-- R7c: replace forward media policy with the exact DEPLOYED baseline form
DROP POLICY IF EXISTS "Organizers read media for their events" ON public.media_objects;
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

-- R7d: replace forward storage-read policy with the exact baseline form
-- (owner + manager branches identical; public-accepted branch restored)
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
      OR EXISTS (
        SELECT 1 FROM public.contributions c
        JOIN public.events e ON e.id = c.event_id
        WHERE c.storage_path = storage.objects.name
          AND c.state = 'accepted'
          AND e.visibility = 'public'
      )
    )
  );

-- ----------------------------------------------------------------------------
-- R6 (reverses F6): drop rate_limits            *** LOSSY: counters lost ***
-- R5 (reverses F5): drop organizer_sessions     *** LOSSY: sessions lost ***
-- R4 (reverses F4): drop recovery_attempts      *** LOSSY: lockouts lost ***
-- (indexes and the recovery_attempts trigger drop with their tables)
-- ----------------------------------------------------------------------------
DROP TABLE public.rate_limits;
DROP TABLE public.organizer_sessions;
DROP TABLE public.recovery_attempts;

-- ----------------------------------------------------------------------------
-- R3 (reverses F3): drop guest_sessions.expires_at   *** LOSSY ***
-- ----------------------------------------------------------------------------
DROP INDEX IF EXISTS public.idx_guest_sessions_expires;
ALTER TABLE public.guest_sessions DROP COLUMN expires_at;

-- ----------------------------------------------------------------------------
-- R2 (reverses F2): guest_recoveries back to deployed shape   *** LOSSY ***
-- consumed_at (retained advisory column) is untouched by both directions.
-- ----------------------------------------------------------------------------
DROP INDEX IF EXISTS public.idx_guest_recoveries_expires;
ALTER TABLE public.guest_recoveries
  DROP CONSTRAINT guest_recoveries_event_phone_session_key;
ALTER TABLE public.guest_recoveries
  DROP CONSTRAINT guest_recoveries_requesting_session_fk;
ALTER TABLE public.guest_recoveries
  DROP CONSTRAINT guest_recoveries_uses_within_cap;
ALTER TABLE public.guest_recoveries
  DROP CONSTRAINT guest_recoveries_attempts_non_negative;
ALTER TABLE public.guest_recoveries
  DROP COLUMN uses;
ALTER TABLE public.guest_recoveries
  DROP COLUMN requesting_session_id;

-- ----------------------------------------------------------------------------
-- R1 (reverses F1): visibility default back to 'public' (baseline/deployed)
-- No data change; affects only rows inserted after rollback.
-- ----------------------------------------------------------------------------
ALTER TABLE public.events
  ALTER COLUMN visibility SET DEFAULT 'public';

COMMIT;

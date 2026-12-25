# SONKHA — TA-1B.1 MIGRATION BUNDLE: MAPPING, VERIFICATION & ROLLBACK

**Status:** authored, syntax-validated, **not executed anywhere**. Staging service-role authentication **confirmed HTTP 200** (founder-confirmed 2026-12-25 from the founder's local environment; no credential values recorded anywhere in this bundle). Ready for founder-approved staging execution.
**Base commit:** `47983f8` (origin/main; sandbox fast-forwarded `baf6ae6` → `c2cd8fe` → `47983f8`, tree clean before authoring).
**Authority:** Phase B Decision Register D1–D10; Phase B.1 Assessment Deliverable D.1/D.2/D.3; Task 21 deployed-schema capture; Task 24 staging findings.

## 0. Bundle contents

| # | File | Role |
|---|---|---|
| 1 | `supabase/migrations/20261225000000_ta1b1_baseline.sql` | Deployed-schema parity baseline (D7 migration #1): 16 tables, 11 named indexes (+ constraint indexes), 5 functions, 3 triggers, 25 public policies, 3 storage policies, private `sonkha-media` bucket |
| 2 | `supabase/migrations/20261225000001_ta1b1_forward_hardening.sql` | Forward migration (D7 migration #2+): D5 visibility default, D.2.1–D.2.5 additive schema, D4 policy/EXECUTE/grant lock-down |
| 3 | `supabase/TA1B1_MAPPING_AND_ROLLBACK.md` | This document |
| 4 | `supabase/TA1B1_ROLLBACK_FORWARD.sql` | **Exact reverse SQL for file 2** (steps R9–R1: grants, EXECUTE, default privileges, policies, drops, visibility default). Deliberately outside `migrations/` so it can never be picked up as a forward migration. Grammar-validated, never executed |

Both SQL files parse cleanly under the PostgreSQL grammar (verified with pglast: 128 + 51 statements). Parsing proves grammar only — **no statement has been executed** against any database.

### Pre-apply gates (all must hold before execution)

1. **Staging is empty:** `SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';` → **0** (verified Task 24; re-verify at apply time).
2. **Staging credential authenticates:** ✅ **CONFIRMED — HTTP 200** (founder-confirmed 2026-12-25: staging service-role authentication succeeded against SONKHA-STAGING REST from the founder's local environment. No credential values are recorded in this repository, bundle, or documentation.)
3. **Apply route decided (founder):** the repo also contains three older migration files (`20261011…`, `20261029…`, `20261101…_v3`) and `supabase/storage_setup.sql`, which this bundle supersedes **for the staging bootstrap**. Apply files 1→2 in order via the SQL editor, **or** via Supabase CLI only after deciding migration-history repair. Do not blindly `db push` all files: staging has no recorded migration history (`list_migrations` empty, Task 24), and replaying v1→v2→v3→TA-1b.1 is untested.
4. **Production is out of scope:** this bundle assumes empty tables (see §4). Never apply to production as-is.

---

## 1. Fact → provision → verification mapping

### 1.1 Tables, columns, defaults (deployed production facts)

| Production fact (Task 21 capture + 2026-12-25 fresh reads) | Migration provision | Post-apply verification (staging, read-only) |
|---|---|---|
| 16 public tables: `profiles, events, event_access_codes, access_code_rate_limits, event_memberships, manager_permissions, guest_sessions, guest_recoveries, access_grants, media_objects, contributions, capacity_purchases, payment_transactions, album_extensions, activity_logs, notifications` (167 columns, types/nullability/defaults/checks as captured) | Baseline §3–§17 reproduce all 16 from repo v3 (verified column-identical to deployed) | V1 + V2 below: table count and spot columns |
| PK defaults deployed = `gen_random_uuid()` (fresh capture; differs textually from v3's `public.uuid_generate_v4()`) | Baseline uses `pg_catalog.gen_random_uuid()` throughout (17 sites incl. 2 inside RPC bodies) — exact deployed parity, no extension needed | V2: defaults show `gen_random_uuid()` |
| `events.visibility` CHECK (`public`,`private`), deployed default `'public'` | Baseline keeps `'public'`; forward **F1** sets `DEFAULT 'private'` (D5) | V2: `column_default = 'private'::character varying` |
| `contributions` UNIQUE(`event_id`,`idempotency_key`); `guest_sessions.session_token_hash` UNIQUE; `access_grants.grant_token_hash` UNIQUE; `media_objects.storage_path` UNIQUE; `event_access_codes.code` UNIQUE; `capacity_purchases.provider_reference` UNIQUE; `payment_transactions.provider_tx_id` UNIQUE; `event_memberships` UNIQUE(`event_id`,`user_id`); `manager_permissions.membership_id` UNIQUE | Baseline §3–§17 (constraint-backed, as deployed) | V3-analog: `SELECT conname FROM pg_constraint WHERE connamespace='public'::regnamespace AND contype='u' ORDER BY 1;` → all 9 present |
| `guest_sessions` has **no** `expires_at` (deployed) | Forward **F3** adds `expires_at TIMESTAMPTZ` (nullable until B.4 writer lands) + index (D.2.3/D3) | V2: column present, `is_nullable=YES` |
| `guest_recoveries` deployed shape: no session keying, no `uses`, no uniqueness beyond PK, `consumed_at` flag | Forward **F2** adds `requesting_session_id` (NOT NULL, FK→`guest_sessions` CASCADE), `uses` (0–4 CHECK), UNIQUE(`event_id`,`phone_number_hash`,`requesting_session_id`); `consumed_at` retained advisory-only (D.2.1) | V2 + V3 |
| No `organizer_sessions`, `recovery_attempts`, `rate_limits` tables (deployed) | Forward **F4/F5/F6** create them (D.2.2/D.2.4/D.2.5); F5 mirrors TA-1a `OrganizerSessionRecord` field-for-field (see §3) | V1 + V9 |

### 1.2 Foreign keys (24 deployed FKs — fresh capture 2026-12-25)

All 24 deployed FK definitions match repo v3 exactly (CASCADE/SET NULL/no-action per column, enumerated in analysis); baseline §3–§17 reproduce them, plus forward adds: `guest_recoveries.requesting_session_id → guest_sessions(id) ON DELETE CASCADE`, `recovery_attempts.event_id → events(id) ON DELETE CASCADE`, `organizer_sessions.user_id → profiles(id) ON DELETE CASCADE`. Expected staging total: **27 FKs**.

Verification: `SELECT count(*) FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace;` → **27**.

### 1.3 Indexes, functions, triggers

| Fact | Provision | Verification |
|---|---|---|
| 11 named indexes (events status; access-codes event; contributions event/state, guest-session, accepted-timeline partial, storage-path; guest_sessions event, token-hash; activity_logs event; notifications recipient; access-code-rate-limits blocked partial) | Baseline §18 verbatim (11). Forward adds **7**: `idx_guest_recoveries_expires`, `idx_guest_sessions_expires`, `idx_recovery_attempts_expires`, `idx_organizer_sessions_user`, `idx_organizer_sessions_expires`, `idx_organizer_sessions_idle_expires`, `idx_rate_limits_blocked`. **Corrected total: 18 named `idx_*`** (an earlier draft misstated forward as 5 / total as 17; the SQL was always 7/18 — no index removed to fit a count) | `SELECT indexname FROM pg_indexes WHERE schemaname='public' AND strpos(indexname,'idx_')=1 ORDER BY 1;` → **18 rows**. Total `pg_indexes` public rows = **49** (baseline 37 = 11 named + 16 PK + 10 unique; forward +12 = 7 named + 3 PK + 2 unique incl. `organizer_sessions.token_hash` and the `guest_recoveries` redesigned key) |
| 5 functions: `reserve_contribution_slot`, `confirm_contribution_upload`, `remove_contribution`, `verify_event_access_code` (SECURITY DEFINER, `search_path=''`) + `set_updated_at` (INVOKER trigger fn) | Baseline §2 + §19: bodies verbatim from v3 except `gen_random_uuid()` substitution (2 sites) | V5 |
| 3 triggers: `trg_events_updated_at`, `trg_manager_permissions_updated_at`, `trg_profiles_updated_at` (BEFORE UPDATE → `set_updated_at()`) | Baseline §3/§4/§7; forward adds `trg_recovery_attempts_updated_at` (F4) → 4 total | `SELECT trigger_name, event_object_table FROM information_schema.triggers WHERE trigger_schema='public' ORDER BY 1;` → 4 rows |

### 1.4 RLS policies (25 public + 3 storage deployed → 23 + 3 final)

Baseline §21/§22 reproduces deployed policies with the two captured deployed definitions adopted as truth (D7):

- **Contributions organizer policy** — deployed tighter form adopted: owner **OR** member with `can_view_dashboard OR can_view_album`, named `"Organizers read permitted event contributions"` (exact deployed qual captured 2026-12-25; semantics are **OR**, not AND).
- **Media-objects policy** — deployed public branch adopted in baseline (`visibility='public' AND status IN ('live','completed')`). *Note: a second, minor deployed tightening beyond the one item in the earlier drift list.*

Forward **F7** (D4) then removes the public surface:

| Policy | Action | Remaining access |
|---|---|---|
| `"Public events readable by all"` (events SELECT) | **Dropped** | Owners-manage + Managers-read policies unchanged |
| `"Public can view accepted contributions"` (contributions SELECT) | **Dropped** | Organizer policy + INSERT deny (`false`) unchanged |
| `"Media objects readable for visible events"` | **Recreated** as `"Organizers read media for their events"` without the public branch (owner / manager-`can_view_album` branches verbatim) | Organizers only |
| `"Storage read access"` | **Recreated** without the public-accepted-photo branch (owner / permitted-manager branches verbatim) | Organizers only; guests via Express signed URLs (B.5) |
| All other **22** public policies (events owner-manage + manager-read ×2; profiles ×3; access codes ×2; rate-limits deny ×1; memberships ×2; permissions ×2; guest-session/recovery/grant denies ×3; contributions organizer-read (baseline-adopted) + INSERT deny ×2; capacity ×1; payments ×1; album extensions ×1; activity logs ×1; notifications ×1) | Unchanged by the forward migration, verbatim from deployed. Final public count: 22 unchanged + recreated media policy = **23** | As deployed |

Verification: V4 (counts 23/3; dropped names absent).

### 1.5 Storage bucket

Deployed: `sonkha-media`, `public=false`, `file_size_limit=26214400`, MIME jpeg/png/webp/heic/heif. Baseline §22 inserts identical row (`ON CONFLICT DO UPDATE` self-healing). Verification: V8.

**Storage policy conditions — baseline (deployed parity) → forward (audited 2026-12-25, text-compared).** All three policies are scoped `bucket_id='sonkha-media'`; object paths are `events/<event_id>/<file>`, so folder segment `[2]` is the owning event and `[1]` must be `'events'` (INSERT). Resulting access:

| Operation | Owner condition (auth.uid() = event owner) | Manager condition (membership on folder event) | Other branch |
|---|---|---|---|
| SELECT "Storage read access" | ✔ folder event's `owner_id = auth.uid()` | `can_view_album OR can_download_photos` | Baseline only: public branch (accepted contribution in a `public` event). **Forward deletes this branch** |
| INSERT "Storage upload access" | ✔ same owner test | `can_add_photos` | Pre-existing (unchanged): pending-upload slot exists with `storage_path = object name` and matching event |
| DELETE "Storage delete access" | ✔ same owner test | `can_remove_photos` | none |

**Qualification fix, no broadening (verified):** baseline/pre-existing SQL used unqualified `storage.foldername(name)` in 8 policy sites (read owner+manager, insert folder-check + owner + manager + pending, delete owner + manager). Inside the owner branches the innermost query is `FROM public.events e`, and `events` **has** a `name` column — so `name` bound to `events.name`, the owner test compared an event id to a folder parsed from the event's display name, and the owner branch could essentially never match (confirmed in the deployed `pg_policies` deparse, which renders `storage.foldername(e.name)`). The manager/pending branches worked because `event_memberships`/`contributions` have no `name` column, so resolution fell through to `storage.objects.name`. The baseline qualifies all 8 sites as `storage.foldername(storage.objects.name)`. This changes *name resolution only*, to the column the manager branches and the deployed deparse already used: **no new principal, bucket, folder condition, or visibility condition is introduced**, and the forward migration's owner/manager EXISTS blocks are **text-identical** to baseline (verified by normalized-text comparison) — the sole forward change is deleting the public SELECT branch, strictly narrowing access. Net effect: owner storage access becomes functional as originally intended in v3/deployed design; manager access is unchanged; anonymous/public access is reduced (forward).

### 1.6 Privileges (the Task 24 staging finding)

Deployed-equivalent posture assumed by D1/D4: Express server-side with service-role key is the **only** data path; anon/publishable key must yield nothing.

- Baseline §20 reproduces v3 function grants verbatim (transition state only).
- Forward **F8**: `REVOKE EXECUTE` on all 4 SECURITY DEFINER functions from `PUBLIC, anon, authenticated`; `GRANT EXECUTE … TO service_role` only. (`set_updated_at()` is INVOKER trigger-only — untouched.) Internal identity checks inside `reserve_contribution_slot` (owner/manager via `auth.uid()`, service-role + trusted-user delegation) remain functional through the server.
- Forward **F9**: `REVOKE ALL` on all 19 public tables from `PUBLIC, anon, authenticated`; `GRANT ALL … TO service_role`; plus `ALTER DEFAULT PRIVILEGES FOR ROLE postgres` so future migration-created tables inherit the locked posture (closes the `ensure_rls` default-grant exposure).

Verification: V6 (EXECUTE) + V7 (table grants).

---

## 2. Post-apply verification queries (read-only; run on SONKHA-STAGING)

Run after both files apply. All are `SELECT` catalog queries — safe, no writes.

```sql
-- V1: table + RLS inventory            EXPECT: 19 | 19
SELECT (SELECT count(*) FROM information_schema.tables
         WHERE table_schema='public' AND table_type='BASE TABLE') AS public_tables,
       (SELECT count(*) FROM pg_tables
         WHERE schemaname='public' AND rowsecurity)               AS rls_enabled;

-- V2: key columns/defaults             EXPECT: rows as annotated
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema='public' AND (
  (table_name='guest_recoveries' AND column_name IN ('requesting_session_id','uses'))
  OR (table_name='guest_sessions' AND column_name='expires_at')
  OR (table_name='events' AND column_name='visibility'))
ORDER BY 1,2;
-- guest_recoveries.requesting_session_id uuid NO (no default)
-- guest_recoveries.uses integer NO default 0
-- guest_sessions.expires_at timestamptz YES (nullable until B.4)
-- events.visibility character varying NO default 'private'

-- V3: redesigned unique key            EXPECT: 1 row, UNIQUE (event_id, phone_number_hash, requesting_session_id)
SELECT conname, pg_get_constraintdef(oid)
FROM pg_constraint WHERE conname='guest_recoveries_event_phone_session_key';

-- V4: policy counts + dropped-names    EXPECT: public 23, storage 3; second query 0 rows
SELECT schemaname, count(*) FROM pg_policies
WHERE schemaname IN ('public','storage') GROUP BY 1 ORDER BY 1;
SELECT policyname FROM pg_policies
WHERE policyname IN ('Public events readable by all',
                     'Public can view accepted contributions',
                     'Media objects readable for visible events');

-- V5: function security flags          EXPECT: 4 definers prosecdef=t with empty-search_path proconfig entry; set_updated_at prosecdef=f
SELECT p.proname, p.prosecdef, p.proconfig
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public'
  AND p.proname IN ('reserve_contribution_slot','confirm_contribution_upload',
                    'remove_contribution','verify_event_access_code','set_updated_at')
ORDER BY 1;

-- V6: EXECUTE privileges               EXPECT: f | t | f | t
SELECT has_function_privilege('anon','public.verify_event_access_code(varchar)','execute') AS anon_verify,
       has_function_privilege('service_role','public.verify_event_access_code(varchar)','execute') AS svc_verify,
       has_function_privilege('anon','public.reserve_contribution_slot(uuid,varchar,text,varchar,bigint,text,uuid,varchar,integer,integer,uuid)','execute') AS anon_reserve,
       has_function_privilege('service_role','public.reserve_contribution_slot(uuid,varchar,text,varchar,bigint,text,uuid,varchar,integer,integer,uuid)','execute') AS svc_reserve;

-- V7: table grants                     EXPECT: only service_role rows; NO anon/authenticated rows
SELECT grantee, count(*) FROM information_schema.role_table_grants
WHERE table_schema='public' AND grantee IN ('anon','authenticated','service_role')
GROUP BY 1 ORDER BY 1;

-- V8: bucket                           EXPECT: sonkha-media | f | 26214400 | {image/jpeg, image/png, image/webp, image/heic, image/heif}
SELECT id, public, file_size_limit, allowed_mime_types
FROM storage.buckets WHERE id='sonkha-media';

-- V9: new-table column counts          EXPECT: organizer_sessions 13, rate_limits 4, recovery_attempts 9
SELECT table_name, count(*) FROM information_schema.columns
WHERE table_schema='public'
  AND table_name IN ('recovery_attempts','organizer_sessions','rate_limits')
GROUP BY 1 ORDER BY 1;
```

**Acceptance for staging execution (B.1 gate):** V1–V9 all match expectations; repo ↔ staging schema diff = zero against this bundle; `guest_recoveries` unique key present. Any mismatch = stop, do not improvise fixes live.

---

## 3. Key decisions and deviations (founder attention)

1. **Baseline source = repo v3 + deployed corrections**, because no `supabase db pull` artifact exists and credentials must never enter the sandbox. Fresh read-only captures (2026-12-25) upgraded two previously-summarized facts to exact text: the contributions policy qual (**OR** semantics) and all 24 FK definitions (v3 parity confirmed).
2. **Second drift found:** deployed media-objects policy is tighter than v3 (public branch also requires `status IN ('live','completed')`) — the earlier “exactly one drift” list missed it. Baseline adopts deployed; forward then removes the public branch entirely, so final state is unaffected either way.
3. **Latent storage-policy bug fixed:** unqualified `name` in the owner EXISTS branch binds to `events.name`, silently disabling owner storage reads (visible in deployed `pg_policies` deparse). Baseline qualifies `storage.objects.name` everywhere (9 sites). This intentionally changes deployed behaviour to match v3 *intent* — flagging for founder awareness.
4. **`gen_random_uuid()` over `uuid_generate_v4()`:** deployed defaults verified as `gen_random_uuid()`; core-function parity removes extension-schema risk on fresh projects.
5. **`guest_recoveries.consumed_at` retained, advisory:** D.2.1 allowed “drop or keep as advisory”; keeping preserves deployed column inventory while COMMENT marks it non-authoritative. `uses` (CHECK 0–4) is the authoritative counter.
6. **`guest_sessions.expires_at` nullable:** B.4 becomes the writer; a follow-up migration sets `NOT NULL` once every insert populates it. Making it `NOT NULL` now would break the still-in-memory guest flow's eventual port.
7. **`requesting_session_id` FK `ON DELETE CASCADE`:** a recovery record whose requesting session is deleted is unreachable by design (per-requester keying), so cascade cleanup is correct and prevents orphan accumulation.
8. **`organizer_sessions.user_id` FK → `profiles(id)` CASCADE:** TA-1a organizer `id` is the Supabase auth user id, which `profiles.id` mirrors (`profiles.id → auth.users`). B.2 profile provisioning must precede session issuance (already the TA-1b flow order).
9. **Default-privileges lock-down (F9 tail):** beyond D4's letter, included because Task 24 proved staging auto-grants new tables to anon/authenticated. Reversible (see §4) if a future migration workflow needs different defaults.
10. **TA-1a alignment:** `organizer_sessions` is shaped to TA-1a's `OrganizerSessionRecord` (12h absolute / 2h idle CHECKs, role/source CHECKs mirror the TS unions, hashes-only storage). TA-1a code itself is untouched by this bundle; B.2 binds the table to its `OrganizerSessionStore` interface. Also noted: TA-1a already landed the planned fail-closed `SESSION_SIGNING_SECRET` (production throw in `server/auth.ts`) — no migration impact.

---

## 4. Rollback considerations

**Golden rule:** staging rollback is cheap *today* (empty database, no application writer). Every lossy warning below grows teeth once data flows (B.3+). **Exact reverse SQL lives in `supabase/TA1B1_ROLLBACK_FORWARD.sql`** (R9→R1, reverse order, single transaction; grammar-validated, never executed; founder-approved execution only). The table below is its human-readable companion.

**State that cannot safely be reconstructed by reverse SQL (explicit):**
1. **Data** destroyed by the R6/R5/R4 table drops and R3/R2 column drops (counters, live sessions, lockouts, `uses`, `requesting_session_id`, `expires_at` values) — structure returns, data does not.
2. **Bit-exact pre-forward ACL privilege letters** on tables: staging carried platform-assigned default grants (limited letter set, Task 24). R9 restores `GRANT ALL` to `anon, authenticated` and retains `service_role` ALL (superset for the trusted role). Bit-exactness would require capturing `pg_class.relacl`/`pg_default_acl` *before* applying forward — recommended if that fidelity is ever needed.
3. **Pre-F9 default-privileges template detail**, including whether `PUBLIC` ever held an entry (unrecorded). R9 mirrors F9 for `anon`/`authenticated`/`service_role` and deliberately creates **no** PUBLIC default-privileges entry; the platform `ensure_rls` mechanism may still apply its own grants to future tables regardless of template.
4. **Migration-history record**, if applied via CLI: reverse SQL does not delete the `supabase_migrations` history row; reconcile through the same apply route under founder supervision.

### 4.1 Forward-only rollback (undo file 2, keep baseline) — reverse order

| Step | Reverse action | Data loss / risk |
|---|---|---|
| F9 | R9: `GRANT ALL … TO anon, authenticated` (19 tables; `service_role` ALL intentionally retained, `PUBLIC` intentionally not re-granted — see irreconstructible notes 1–2); default privileges: grant back to `anon, authenticated`, revoke `service_role` template grant | **Security regression:** restores anon/authed table grants. No data loss; ACL letter-set not bit-exact (note 1) |
| F8 | `GRANT EXECUTE … TO anon, authenticated` (4 functions) | **Security regression:** reopens RPC surface to anon key. No data loss |
| F7d | Recreate `"Storage read access"` with public-accepted branch | Privacy regression for public-event photos. No data loss |
| F7c | Drop `"Organizers read media for their events"`; recreate deployed `"Media objects readable for visible events"` (with live/completed public branch) | Privacy regression (public metadata). No data loss |
| F7b/F7a | Recreate `"Public can view accepted contributions"`, `"Public events readable by all"` (exact baseline quals) | Privacy regression (anon reads). No data loss |
| F6 | `DROP TABLE public.rate_limits` | **LOSSY:** all limiter windows/counters reset — brute-force counters restart from zero |
| F5 | `DROP TABLE public.organizer_sessions` | **LOSSY:** all live organizer sessions destroyed → forced re-authentication (acceptable pre-B.2; disruptive after) |
| F4 | `DROP TABLE public.recovery_attempts` (+ its trigger/index auto-drop) | **LOSSY:** caller-lockout state reset — previously locked-out callers regain attempts |
| F3 | `DROP COLUMN guest_sessions.expires_at` | **LOSSY:** absolute-expiry values destroyed; sessions become non-expiring again (TA-6 regression) |
| F2 | Drop unique/FK/CHECKs; `DROP COLUMN uses, requesting_session_id` | **LOSSY + SECURITY-BLOCKING REVERSAL:** use-counter history destroyed; per-requester isolation gone — if the B.4 RPC/app still writes per-requester records, Task 15 F-1/F-2 reopen. `consumed_at` values remain but were advisory-only, so no consistent single-use reconstruction is possible |
| F1 | `ALTER COLUMN visibility SET DEFAULT 'public'` | No data loss (existing rows unchanged); **privacy regression** for newly created events only |

### 4.2 Full rollback (undo files 2 + 1) — staging returns to empty

Execute forward rollback (§4.1), then: drop all 16 baseline tables (`DROP TABLE … CASCADE` in any order — CASCADE handles FKs), `DROP FUNCTION` ×5, drop the 3 storage policies, `DELETE FROM storage.buckets WHERE id='sonkha-media'`. **LOSSY by definition:** schema and any staging test data destroyed; acceptable only because staging is a bootstrap sandbox with no production-worth data. Migration-history bookkeeping (if applied via CLI) must be reconciled by the same route used to apply — founder decision (§0 gate 3).

### 4.3 Production warning (non-obvious, read before any prod planning)

This bundle must **never** be applied to production verbatim:

- F2's `SET NOT NULL` on `requesting_session_id` fails or corrupts meaning on populated `guest_recoveries` (no requesting-session values exist for legacy rows; an arbitrary backfill would fabricate isolation boundaries).
- F7/F8/F9 change the live security posture of a populated production database (anon reads/RPC/grants removed) — correct per D1/D4, but must be sequenced with the B.2/B.3 application cutover, not applied cold.
- Production currently holds the only other copy of the deployed schema truth; any prod migration sequence must be authored as new forward migrations against the *recorded baseline*, with backfills and dual-write considerations. That is a separate, later bundle.

---

## 5. Open items for founder

1. **Execution gate — authentication RESOLVED:** staging service-role authentication confirmed **HTTP 200** by the founder (2026-12-25, founder's local environment; no credentials exposed or recorded). Remaining pre-execution gates are founder apply approval and the apply-route decision (§0 gate 3).
2. **Antigravity final review:** no separate Antigravity review artifact was located in the repository or workspace at authoring time. This bundle rests on the Phase B.1 Assessment, the D1–D10 register (incl. Addendum 1), Task 21/24 captures, and the fresh 2026-12-25 policy/FK/default reads. If you hold an Antigravity review elsewhere, diff it against §3 before applying.
3. **Apply route / migration-history decision** (§0 gate 3).
4. **Storage owner-branch fix (§3.3):** confirm the intentional behaviour change (owner storage reads become functional).

---

## 6. Pre-application consistency audit (correction pass, 2026-12-25)

Textual audit of the actual SQL files against this document and V1–V9. No SQL was executed against any database; production was not accessed in this pass.

**Index reconciliation (item 1).** Actual `CREATE INDEX` statements: baseline **11**, forward **7** (`idx_guest_recoveries_expires`, `idx_guest_sessions_expires`, `idx_recovery_attempts_expires`, `idx_organizer_sessions_user`, `idx_organizer_sessions_expires`, `idx_organizer_sessions_idle_expires`, `idx_rate_limits_blocked`). Named `idx_*` total corrected **17 → 18** in §1.3 (draft error was documentary only; no index added or removed). Total public indexes corrected/confirmed: **49** (baseline 37 = 11 named + 16 PK + 10 unique; forward +12 = 7 named + 3 PK + 2 unique). Index-listing query hardened from `LIKE 'idx_%'` (underscore wildcard) to `strpos(indexname,'idx_')=1`.

**Rollback completeness (item 2).** Exact reverse SQL now provided in `TA1B1_ROLLBACK_FORWARD.sql` (R9 grants/default-privileges → R8 EXECUTE grants → R7 baseline policies → R6/R5/R4 drops → R3/R2 column drops → R1 visibility default), grammar-validated. Irreconstructible state is enumerated in §4 (data, ACL letter-set, default-privileges template/PUBLIC entry, CLI history row).

**Storage policy (item 3).** Baseline vs forward SELECT policy text-compared: owner and manager EXISTS conditions **identical**; forward removes only the public-accepted branch. Qualification sites in baseline: 8 (read ×2, insert ×3 + folder check, delete ×2), all `storage.objects.name`, zero unqualified remain. Conditions documented in §1.5. Conclusion: bug fixed for owners, manager access unchanged, no broadening anywhere (forward SELECT strictly narrower than baseline/deployed).

**V1–V9 audit (item 4), expectation-by-expectation vs actual SQL text:**

| Check | Result | Basis |
|---|---|---|
| V1 tables/RLS 19/19 | ✅ textual | Baseline 16 `CREATE TABLE` + 16 `ENABLE RLS`; forward +3/+3 |
| V2 columns/defaults | ✅ textual | F1 `SET DEFAULT 'private'`; F2 `requesting_session_id` (→NOT NULL, no default) + `uses … DEFAULT 0`; F3 `expires_at` nullable; baseline PK defaults `gen_random_uuid()` |
| V3 unique key | ✅ textual | `guest_recoveries_event_phone_session_key UNIQUE(event_id, phone_number_hash, requesting_session_id)` in F2 |
| V4 policies 23 + 3 | ✅ textual | Baseline 28 (25+3); forward drops 2 public, recreates media (renamed) + storage-read → 23+3; dropped names absent |
| V5 function flags | ✅ textual | 4 `SECURITY DEFINER SET search_path=''` bodies verbatim (except uuid fn); `set_updated_at` INVOKER |
| V6 EXECUTE privileges | ✅ textual | F8 REVOKE/GRANT signatures byte-match baseline function identity args (all 4 verified) |
| V7 table grants | ✅ textual | F9 REVOKE/GRANT lists identical, 19 tables both sides |
| V8 bucket | ✅ textual | Baseline §22 insert matches deployed row |
| V9 new-table columns 9/13/4 | ✅ textual | Column lines counted in F4/F5/F6 definitions |

**Empty-staging order audit.** Baseline internal order is dependency-safe on an empty database: `set_updated_at()` (§2) precedes triggers; tables in FK order (`profiles→events→…→contributions→payments`, `media_objects` before `contributions`); indexes (§18) after tables; function bodies (§19) after the tables their `%ROWTYPE` declarations reference; grants (§20) after functions; RLS/policies (§21) and storage (§22) last. Forward order likewise: F1–F3 alter baseline tables; F4/F5 FKs reference `events`/`profiles`; F4 trigger uses baseline `set_updated_at()`; F7 policies reference existing tables/functions; F8 references baseline functions with exact signatures; F9 references all 19 tables (16 baseline + 3 forward, created earlier in the same file). Platform prerequisites are Supabase-standard schemas/roles (`auth.users`, `auth.uid()`, `storage.buckets/objects`, roles `anon`/`authenticated`/`service_role`/`postgres`) present on any fresh Supabase project, staging included. Single-transaction `BEGIN/COMMIT` in each file (no `CONCURRENTLY`) makes each file atomic.

**Migration-history independence.** Neither file reads or writes `supabase_migrations` history, and the baseline is standalone on an empty database (full v3-grade definitions; `IF NOT EXISTS`/`OR REPLACE`/`DROP … IF EXISTS`/`ON CONFLICT` throughout — re-runnable). Two cautions, both already gated in §0: (a) if the superseded v1/v2 files were applied first, `IF NOT EXISTS` would skip upgrades and mask drift — hence “apply only this bundle, to empty staging”; (b) the forward file is intentionally **single-run** (plain `ADD COLUMN`/`CREATE TABLE`); a second run fails cleanly inside its transaction and rolls back, after which V1–V9 (not file presence) are the source of truth for “applied”. Recording history remains the chosen apply route's responsibility (gate 3) — the bundle itself depends on no unrecorded history.

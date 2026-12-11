-- ============================================================
-- Phase 2 (Part C): Settings masters, activity log, recycle bin, Staff role.
--
-- 1. organization_settings: country_codes (picker list, editable), lead_days
--    per occasion / special day type, ack_extra_recipients (more people who
--    get the donation acknowledgment besides Udhaya Sir).
-- 2. special_day_types: master for Amavasai, Pournami, Ekadashi, … (labels,
--    icon, twice a month, on/off). New types can be added; the
--    Star Calendar tables now check against this master instead of a fixed list.
-- 3. Activity log: every add / change / delete of sponsors, family, occasions,
--    donations, plans, settings, templates, users and calendar dates is written
--    to audit_logs (who, when, what changed). Entries can't be edited.
-- 4. Recycle bin: a deleted sponsor, monthly sponsor, family member, occasion,
--    donation, … is kept in deleted_records (with everything deleted along with
--    it) and an admin can restore it.
-- 5. Roles: Admin and Staff. 'staff' users get the same rights as 'collector'.
--
-- Additive and safe to run again. Ends with before/after counts.
-- ============================================================

CREATE TEMP TABLE IF NOT EXISTS _counts_00037 AS
  SELECT (SELECT count(*) FROM sponsors) AS sponsors, (SELECT count(*) FROM monthly_sponsors) AS monthly_sponsors,
         (SELECT count(*) FROM donations) AS donations, (SELECT count(*) FROM monthly_observances) AS observances,
         (SELECT count(*) FROM audit_logs) AS audit_logs;

-- 1. Settings ------------------------------------------------------------------
ALTER TABLE organization_settings ADD COLUMN IF NOT EXISTS country_codes jsonb;
ALTER TABLE organization_settings ADD COLUMN IF NOT EXISTS lead_days jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE organization_settings ADD COLUMN IF NOT EXISTS ack_extra_recipients jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 2. Special day types ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS special_day_types (
  key text PRIMARY KEY CHECK (key ~ '^[a-z_]+$'),
  name_en text NOT NULL,
  name_ta text NOT NULL,
  short_en text,
  icon text NOT NULL DEFAULT '🙏',
  twice_monthly boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  builtin boolean NOT NULL DEFAULT false,
  sort_order int NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO special_day_types (key, name_en, name_ta, short_en, icon, twice_monthly, builtin, sort_order) VALUES
  ('amavasai', 'Amavasai (New Moon)', 'அமாவாசை', 'Amavasai', '🌑', false, true, 1),
  ('pournami', 'Pournami (Full Moon)', 'பௌர்ணமி', 'Pournami', '🌕', false, true, 2),
  ('ekadashi', 'Ekadashi', 'ஏகாதசி', 'Ekadashi', '🙏', true, true, 3),
  ('pradosham', 'Pradosham', 'பிரதோஷம்', 'Pradosham', '🪔', true, true, 4),
  ('sankatahara', 'Sankatahara Chaturthi', 'சங்கடஹர சதுர்த்தி', 'Sankatahara Chaturthi', '🐘', false, true, 5),
  ('sashti', 'Sashti Viratham', 'சஷ்டி விரதம்', 'Sashti', '🦚', true, true, 6),
  ('shivaratri', 'Maadha Shivaratri', 'மாத சிவராத்திரி', 'Maadha Shivaratri', '🔱', false, true, 7)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE special_day_types ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "special_day_types_select" ON special_day_types;
CREATE POLICY "special_day_types_select" ON special_day_types FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "special_day_types_insert" ON special_day_types;
CREATE POLICY "special_day_types_insert" ON special_day_types FOR INSERT TO authenticated WITH CHECK (current_app_role() = 'admin');
DROP POLICY IF EXISTS "special_day_types_update" ON special_day_types;
CREATE POLICY "special_day_types_update" ON special_day_types FOR UPDATE TO authenticated
  USING (current_app_role() = 'admin') WITH CHECK (current_app_role() = 'admin');
-- Built-in types can be renamed or switched off, not deleted (the app knows their rules).
DROP POLICY IF EXISTS "special_day_types_delete" ON special_day_types;
CREATE POLICY "special_day_types_delete" ON special_day_types FOR DELETE TO authenticated USING (current_app_role() = 'admin' AND NOT builtin);

-- The fixed lists on the Star Calendar tables become a link to the master.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT con.conrelid::regclass AS tbl, con.conname
    FROM pg_constraint con
    WHERE con.contype = 'c'
      AND con.conrelid IN ('monthly_observances'::regclass, 'event_wish_logs'::regclass, 'event_wish_templates'::regclass)
      AND pg_get_constraintdef(con.oid) LIKE '%event_key%amavasai%'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tbl, c.conname);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'monthly_observances_event_key_fkey') THEN
    ALTER TABLE monthly_observances ADD CONSTRAINT monthly_observances_event_key_fkey
      FOREIGN KEY (event_key) REFERENCES special_day_types(key) ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'event_wish_templates_event_key_fkey') THEN
    ALTER TABLE event_wish_templates ADD CONSTRAINT event_wish_templates_event_key_fkey
      FOREIGN KEY (event_key) REFERENCES special_day_types(key) ON UPDATE CASCADE;
  END IF;
END $$;

-- 3. Activity log --------------------------------------------------------------------
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS user_name text;
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS summary text;
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id);
-- The log can't be edited from the app.
DROP POLICY IF EXISTS "audit_logs_update" ON audit_logs;
DROP POLICY IF EXISTS "audit_logs_delete" ON audit_logs;

CREATE OR REPLACE FUNCTION activity_label(t text, r jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(
    nullif(r->>'full_name', ''), nullif(r->>'name', ''), nullif(r->>'person_name', ''),
    CASE WHEN t = 'donations' THEN concat_ws(' · ', '₹' || (r->>'amount'), nullif(r->>'in_name_of', ''), r->>'donation_date') END,
    CASE WHEN t = 'monthly_observances' THEN concat_ws(' · ', r->>'event_key', coalesce(r->>'override_date', r->>'date')) END,
    nullif(r->>'type', ''), nullif(r->>'plan_type', ''), nullif(r->>'email', ''), r->>'id')
$$;

CREATE OR REPLACE FUNCTION log_activity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  n jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  changed jsonb := '{}'::jsonb;
  k text;
  uid uuid;
  uname text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    FOR k IN SELECT jsonb_object_keys(n) LOOP
      CONTINUE WHEN k IN ('updated_at', 'created_at');
      IF (o->k) IS DISTINCT FROM (n->k) THEN
        changed := changed || jsonb_build_object(k, jsonb_build_object('from', o->k, 'to', n->k));
      END IF;
    END LOOP;
    IF changed = '{}'::jsonb THEN RETURN NEW; END IF;
    -- A user's own preferences (language, calendar toggle) are not activity.
    IF TG_TABLE_NAME = 'app_users' AND NOT (changed ?| ARRAY['role', 'active', 'full_name', 'email', 'phone']) THEN RETURN NEW; END IF;
  END IF;
  SELECT u.id, coalesce(nullif(u.full_name, ''), u.email) INTO uid, uname FROM app_users u WHERE u.id = auth.uid();
  INSERT INTO audit_logs (user_id, user_name, action, entity_type, entity_id, summary, details)
  VALUES (
    uid, coalesce(uname, 'System'),
    CASE TG_OP WHEN 'INSERT' THEN 'added' WHEN 'UPDATE' THEN
      CASE WHEN TG_TABLE_NAME = 'monthly_sponsors' AND (o->>'deleted_at') IS NULL AND (n->>'deleted_at') IS NOT NULL THEN 'deleted'
           WHEN TG_TABLE_NAME = 'monthly_sponsors' AND (o->>'deleted_at') IS NOT NULL AND (n->>'deleted_at') IS NULL THEN 'restored'
           ELSE 'changed' END
    ELSE 'deleted' END,
    TG_TABLE_NAME,
    nullif(coalesce(n->>'id', o->>'id'), '')::uuid,
    activity_label(TG_TABLE_NAME, coalesce(n, o)),
    CASE WHEN TG_OP = 'UPDATE' THEN jsonb_build_object('changed', changed) ELSE NULL END
  );
  RETURN coalesce(NEW, OLD);
EXCEPTION WHEN others THEN
  -- Never block a save because the log failed.
  RETURN coalesce(NEW, OLD);
END;
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sponsors', 'monthly_sponsors', 'family_members', 'monthly_family_members', 'special_occasions',
                           'donations', 'sponsorship_plans', 'organization_settings', 'message_templates', 'app_users',
                           'monthly_observances', 'special_day_types', 'occasion_types']
  LOOP
    IF to_regclass(t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_log_activity ON %I', t);
      EXECUTE format('CREATE TRIGGER trg_log_activity AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION log_activity()', t);
    END IF;
  END LOOP;
END $$;

-- 4. Recycle bin ------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS deleted_records (
  id bigserial PRIMARY KEY,
  -- One delete (with everything deleted along with it) = one batch.
  batch bigint NOT NULL,
  table_name text NOT NULL,
  record_id uuid,
  label text,
  row_data jsonb NOT NULL,
  deleted_at timestamptz NOT NULL DEFAULT now(),
  deleted_by uuid,
  deleted_by_name text,
  restored_at timestamptz,
  restored_by_name text
);
CREATE INDEX IF NOT EXISTS idx_deleted_records_batch ON deleted_records (batch);
CREATE INDEX IF NOT EXISTS idx_deleted_records_deleted ON deleted_records (deleted_at DESC);

ALTER TABLE deleted_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deleted_records_select" ON deleted_records;
CREATE POLICY "deleted_records_select" ON deleted_records FOR SELECT TO authenticated USING (current_app_role() = 'admin');

CREATE OR REPLACE FUNCTION keep_deleted_record() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid; uname text;
BEGIN
  SELECT u.id, coalesce(nullif(u.full_name, ''), u.email) INTO uid, uname FROM app_users u WHERE u.id = auth.uid();
  INSERT INTO deleted_records (batch, table_name, record_id, label, row_data, deleted_by, deleted_by_name)
  VALUES (txid_current(), TG_TABLE_NAME, nullif(to_jsonb(OLD)->>'id', '')::uuid, activity_label(TG_TABLE_NAME, to_jsonb(OLD)),
          to_jsonb(OLD), uid, coalesce(uname, 'System'));
  RETURN OLD;
END;
$$;

-- Parents before children, so a restore puts links back in order.
CREATE OR REPLACE FUNCTION recycle_order(t text) RETURNS int LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE t WHEN 'sponsors' THEN 1 WHEN 'monthly_sponsors' THEN 2 WHEN 'family_members' THEN 3 WHEN 'monthly_family_members' THEN 3
                WHEN 'special_occasions' THEN 4 WHEN 'sponsorship_requests' THEN 4 WHEN 'sponsorship_plans' THEN 4
                WHEN 'donations' THEN 5 WHEN 'monthly_payments' THEN 5 WHEN 'interactions' THEN 5 WHEN 'tasks' THEN 5 ELSE 9 END
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sponsors', 'monthly_sponsors', 'family_members', 'monthly_family_members', 'special_occasions',
                           'sponsorship_requests', 'sponsorship_plans', 'donations', 'monthly_payments', 'interactions', 'tasks']
  LOOP
    IF to_regclass(t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_keep_deleted ON %I', t);
      EXECUTE format('CREATE TRIGGER trg_keep_deleted BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION keep_deleted_record()', t);
    END IF;
  END LOOP;
END $$;

-- Restore one delete (admin only). Rows that exist again are left alone. Returns rows restored.
CREATE OR REPLACE FUNCTION restore_deleted(p_batch bigint) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r record;
  cols text;
  n int;
  total int := 0;
  uname text;
BEGIN
  IF current_app_role() IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'Only an admin can restore.'; END IF;
  SELECT coalesce(nullif(full_name, ''), email) INTO uname FROM app_users WHERE id = auth.uid();
  FOR r IN SELECT * FROM deleted_records WHERE batch = p_batch AND restored_at IS NULL ORDER BY recycle_order(table_name), id LOOP
    SELECT string_agg(quote_ident(column_name), ', ') INTO cols
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = r.table_name AND is_generated = 'NEVER'
      AND r.row_data ? column_name;
    EXECUTE format('INSERT INTO %I (%s) SELECT %s FROM jsonb_populate_record(NULL::%I, $1) ON CONFLICT DO NOTHING',
                   r.table_name, cols, cols, r.table_name) USING r.row_data;
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    UPDATE deleted_records SET restored_at = now(), restored_by_name = coalesce(uname, 'Admin') WHERE id = r.id;
  END LOOP;
  RETURN total;
END;
$$;
GRANT EXECUTE ON FUNCTION restore_deleted(bigint) TO authenticated;

-- Monthly sponsors are soft-deleted (deleted_at); restoring clears it.
CREATE OR REPLACE FUNCTION restore_monthly_sponsor(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF current_app_role() IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'Only an admin can restore.'; END IF;
  UPDATE monthly_sponsors SET deleted_at = NULL, updated_at = now() WHERE id = p_id;
END;
$$;
GRANT EXECUTE ON FUNCTION restore_monthly_sponsor(uuid) TO authenticated;

-- 5. Roles: Admin and Staff -------------------------------------------------------------
-- 'staff' has the same rights as 'collector' (the app shows both as Staff).
CREATE OR REPLACE FUNCTION current_app_role()
RETURNS text LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT CASE role WHEN 'staff' THEN 'collector' ELSE role END FROM app_users WHERE id = auth.uid();
$$;
GRANT EXECUTE ON FUNCTION current_app_role() TO authenticated;

SELECT 'before' AS run, sponsors, monthly_sponsors, donations, observances, audit_logs, NULL::bigint AS special_day_types FROM _counts_00037
UNION ALL
SELECT 'after', (SELECT count(*) FROM sponsors), (SELECT count(*) FROM monthly_sponsors), (SELECT count(*) FROM donations),
       (SELECT count(*) FROM monthly_observances), (SELECT count(*) FROM audit_logs), (SELECT count(*) FROM special_day_types);

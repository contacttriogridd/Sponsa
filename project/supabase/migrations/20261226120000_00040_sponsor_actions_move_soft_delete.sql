-- ============================================================
-- Sponsor actions (26 Dec 2026): Edit, Move between Sponsors and Monthly
-- Sponsors, Change category, soft Delete / Restore, History.
--
-- TAKE A DATABASE BACKUP BEFORE RUNNING THIS ON LIVE DATA
-- (Settings → Backup in the app, or Supabase → Database → Backups).
--
-- 1. sponsors: deleted_at / deleted_by_name (soft delete), moved_at /
--    moved_to_monthly_id (moved to Monthly Sponsors), hidden_state (which
--    occasions, family members and plans were switched off when hidden, so a
--    restore or a move back switches exactly those on again).
--    monthly_sponsors: deleted_by_name, moved_at, moved_to_sponsor_id, hidden_state.
--    A deleted or moved monthly sponsor gets deleted_at and status Stopped (the
--    old status is kept in hidden_state and put back), so every list that
--    already hides deleted or stopped monthly sponsors hides it too.
--    monthly_family_members.family_member_id: the Sponsors-side family member
--    it was copied from / to, so moving back updates the same person.
-- 2. move_sponsor(kind, id, details): the whole move in one transaction.
--    Matching details are copied, the record is hidden from the old list,
--    pending (never sent) reminders of the old type are removed and the new
--    type's reminders are generated. Donations are NOT changed: they keep the
--    sponsor type, sponsor and name they were recorded under, so reports and
--    totals stay the same. Message history gets the new record's link as well.
--    Moving back re-uses the hidden record, so nothing is lost.
-- 3. delete_sponsor / restore_sponsor (Admin only): soft delete. Donations stay
--    with the sponsor's name; reminders stop; Restore brings everything back.
-- 4. History: each move, delete and restore is written to audit_logs as one
--    clear entry (who, when, old and new values). Edits and category changes
--    were already logged by the activity trigger (migration 00037).
-- 5. Reminders: generate_due_reminders skips deleted / moved sponsors; changing
--    an occasion's type or date removes its pending reminders so the next run
--    makes them with the new category.
--
-- Additive and safe to run again. No sponsor, donation or reminder history is
-- deleted. Ends with before/after counts (donation count and total must match).
-- ============================================================

CREATE TEMP TABLE IF NOT EXISTS _counts_00040 AS
  SELECT (SELECT count(*) FROM sponsors) AS sponsors, (SELECT count(*) FROM monthly_sponsors) AS monthly_sponsors,
         (SELECT count(*) FROM donations) AS donations, (SELECT coalesce(sum(amount), 0) FROM donations) AS donations_total,
         (SELECT count(*) FROM family_members) AS family_members, (SELECT count(*) FROM monthly_family_members) AS monthly_family_members,
         (SELECT count(*) FROM special_occasions) AS occasions;

-- 1. Columns -----------------------------------------------------------------------
ALTER TABLE sponsors ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE sponsors ADD COLUMN IF NOT EXISTS deleted_by_name text;
ALTER TABLE sponsors ADD COLUMN IF NOT EXISTS moved_at timestamptz;
ALTER TABLE sponsors ADD COLUMN IF NOT EXISTS moved_to_monthly_id uuid;
ALTER TABLE sponsors ADD COLUMN IF NOT EXISTS hidden_state jsonb;
ALTER TABLE monthly_sponsors ADD COLUMN IF NOT EXISTS deleted_by_name text;
ALTER TABLE monthly_sponsors ADD COLUMN IF NOT EXISTS moved_at timestamptz;
ALTER TABLE monthly_sponsors ADD COLUMN IF NOT EXISTS moved_to_sponsor_id uuid;
ALTER TABLE monthly_sponsors ADD COLUMN IF NOT EXISTS hidden_state jsonb;
ALTER TABLE monthly_family_members ADD COLUMN IF NOT EXISTS family_member_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sponsors_moved_to_monthly_id_fkey') THEN
    ALTER TABLE sponsors ADD CONSTRAINT sponsors_moved_to_monthly_id_fkey
      FOREIGN KEY (moved_to_monthly_id) REFERENCES monthly_sponsors(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'monthly_sponsors_moved_to_sponsor_id_fkey') THEN
    ALTER TABLE monthly_sponsors ADD CONSTRAINT monthly_sponsors_moved_to_sponsor_id_fkey
      FOREIGN KEY (moved_to_sponsor_id) REFERENCES sponsors(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'monthly_family_members_family_member_id_fkey') THEN
    ALTER TABLE monthly_family_members ADD CONSTRAINT monthly_family_members_family_member_id_fkey
      FOREIGN KEY (family_member_id) REFERENCES family_members(id) ON DELETE SET NULL;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_sponsors_deleted_at ON sponsors (deleted_at);
CREATE INDEX IF NOT EXISTS idx_monthly_sponsors_moved_to ON monthly_sponsors (moved_to_sponsor_id);

-- 2. Helpers ------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION actor_name() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT coalesce(nullif(full_name, ''), email) FROM app_users WHERE id = auth.uid()), 'System')
$$;

CREATE OR REPLACE FUNCTION log_sponsor_action(p_action text, p_table text, p_id uuid, p_summary text, p_details jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO audit_logs (user_id, user_name, action, entity_type, entity_id, summary, details)
  VALUES ((SELECT id FROM app_users WHERE id = auth.uid()), actor_name(), p_action, p_table, p_id, p_summary, p_details)
$$;

-- Field changes between two versions of a row ("from" / "to"), bookkeeping columns left out.
CREATE OR REPLACE FUNCTION row_changes(o jsonb, n jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE k text; c jsonb := '{}'::jsonb;
BEGIN
  IF o IS NULL OR n IS NULL THEN RETURN NULL; END IF;
  FOR k IN SELECT jsonb_object_keys(n) LOOP
    CONTINUE WHEN k IN ('updated_at', 'created_at', 'hidden_state', 'deleted_at', 'deleted_by_name', 'moved_at', 'moved_to_monthly_id', 'moved_to_sponsor_id');
    IF (o->k) IS DISTINCT FROM (n->k) THEN c := c || jsonb_build_object(k, jsonb_build_object('from', o->k, 'to', n->k)); END IF;
  END LOOP;
  RETURN c;
END;
$$;

-- The standard reminder window: two weeks back to the end of next month (IST).
CREATE OR REPLACE FUNCTION refresh_due_reminders() RETURNS int
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT generate_due_reminders(
    ((now() AT TIME ZONE 'Asia/Kolkata')::date - 14),
    (date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata')) + interval '2 months - 1 day')::date)
$$;

-- Pending (never sent) reminders of a sponsor go; sent / donated ones are history and stay.
CREATE OR REPLACE FUNCTION drop_pending_reminders(p_owner uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM due_reminders WHERE owner_id = p_owner AND status = 'pending';
  IF to_regclass('monthly_due_reminders') IS NOT NULL THEN
    DELETE FROM monthly_due_reminders WHERE monthly_sponsor_id = p_owner AND status = 'pending';
  END IF;
END;
$$;

-- Hide a regular sponsor's occasions, family members and plans; remember which were on.
CREATE OR REPLACE FUNCTION hide_sponsor_parts(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE st jsonb;
BEGIN
  SELECT jsonb_build_object(
    'occasion_ids', coalesce((SELECT jsonb_agg(id) FROM special_occasions WHERE sponsor_id = p_id AND coalesce(active, true)), '[]'::jsonb),
    'family_ids', coalesce((SELECT jsonb_agg(id) FROM family_members WHERE sponsor_id = p_id AND active AND deleted_at IS NULL), '[]'::jsonb),
    'plan_ids', coalesce((SELECT jsonb_agg(id) FROM sponsorship_plans WHERE sponsor_id = p_id AND active), '[]'::jsonb))
  INTO st;
  UPDATE special_occasions SET active = false WHERE sponsor_id = p_id AND coalesce(active, true);
  UPDATE family_members SET active = false WHERE sponsor_id = p_id AND active AND deleted_at IS NULL;
  UPDATE sponsorship_plans SET active = false, updated_at = now() WHERE sponsor_id = p_id AND active;
  PERFORM drop_pending_reminders(p_id);
  UPDATE sponsors SET hidden_state = st WHERE id = p_id;
END;
$$;

-- Switch back on exactly what hide_sponsor_parts switched off, and show the sponsor again.
CREATE OR REPLACE FUNCTION show_sponsor_parts(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE st jsonb;
BEGIN
  SELECT hidden_state INTO st FROM sponsors WHERE id = p_id;
  IF st IS NOT NULL THEN
    UPDATE special_occasions SET active = true
      WHERE id IN (SELECT (jsonb_array_elements_text(coalesce(st->'occasion_ids', '[]'::jsonb)))::uuid);
    UPDATE family_members SET active = true
      WHERE deleted_at IS NULL AND id IN (SELECT (jsonb_array_elements_text(coalesce(st->'family_ids', '[]'::jsonb)))::uuid);
    UPDATE sponsorship_plans SET active = true, updated_at = now()
      WHERE id IN (SELECT (jsonb_array_elements_text(coalesce(st->'plan_ids', '[]'::jsonb)))::uuid);
  END IF;
  UPDATE sponsors SET deleted_at = NULL, deleted_by_name = NULL, moved_at = NULL, moved_to_monthly_id = NULL, hidden_state = NULL, updated_at = now()
  WHERE id = p_id;
END;
$$;

-- A birthday occasion (yearly) for a sponsor or one of their family members, if they have none.
CREATE OR REPLACE FUNCTION ensure_birthday_occasion(p_sponsor uuid, p_member uuid, p_name text, p_relation text, p_dob date, p_lead int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k text := CASE WHEN p_member IS NULL THEN 'self_birthday' ELSE 'family_birthday' END;
        t occasion_types%ROWTYPE;
BEGIN
  IF p_dob IS NULL THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM special_occasions o WHERE o.sponsor_id = p_sponsor AND coalesce(o.active, true)
               AND o.occasion_type_key IN ('self_birthday', 'family_birthday')
               AND ((p_member IS NULL AND o.family_member_id IS NULL AND o.occasion_type_key = 'self_birthday') OR o.family_member_id = p_member)) THEN
    RETURN;
  END IF;
  SELECT * INTO t FROM occasion_types WHERE key = k;
  INSERT INTO special_occasions (sponsor_id, family_member_id, person_name, relationship, occasion_type, occasion_type_key,
                                 occasion_name_en, occasion_name_ta, occasion_date, recurring_yearly, recurrence,
                                 remind_days_before, is_auto_generated, active)
  VALUES (p_sponsor, p_member, p_name, coalesce(nullif(btrim(p_relation), ''), 'Self'), 'Birthday', k,
          t.name_en, t.name_ta, p_dob, true, 'yearly',
          CASE WHEN coalesce(p_lead, 3) > 0 THEN ARRAY[least(coalesce(p_lead, 3), 30), 0] ELSE ARRAY[0] END, true, true);
END;
$$;

-- 3. Move ------------------------------------------------------------------------------
-- p_kind: 'sponsor' (Sponsors → Monthly Sponsors) or 'monthly' (Monthly Sponsors → Sponsors).
-- p_details: what staff filled in the Move window:
--   to Monthly:  amount, star, raasi, payment_day, reminder_recurrence, start_date (all optional)
--   to Sponsors: whatsapp (needed if the person has no number), sponsor_category (needed for a new sponsor), amount (optional)
--   both: kept / carried (the lists shown in the window, saved in the history entry)
CREATE OR REPLACE FUNCTION move_sponsor(p_kind text, p_id uuid, p_details jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d jsonb := coalesce(p_details, '{}'::jsonb);
  s sponsors%ROWTYPE;
  m monthly_sponsors%ROWTYPE;
  f record;
  mf record;
  v_target uuid;
  v_found boolean;
  v_old jsonb;
  v_new jsonb;
  v_phone text;
  v_address text;
  v_amount numeric;
  v_dob date;
  v_fid uuid;
  v_category text;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF current_app_role() IS DISTINCT FROM 'admin' AND current_app_role() IS DISTINCT FROM 'collector' THEN
    RAISE EXCEPTION 'Only Admin or Staff can move sponsors.';
  END IF;
  -- One clear history entry per move instead of one per changed row.
  PERFORM set_config('app.skip_activity_log', 'on', true);

  IF p_kind = 'sponsor' THEN
    SELECT * INTO s FROM sponsors WHERE id = p_id FOR UPDATE;
    IF NOT FOUND OR s.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'This sponsor is no longer in the Sponsors list.'; END IF;

    -- The same person's monthly record: hidden by an earlier move, or already in both lists.
    SELECT * INTO m FROM monthly_sponsors
    WHERE moved_to_sponsor_id = p_id
       OR (sponsor_id = p_id AND lower(coalesce(relationship, '')) = 'self' AND deleted_at IS NULL)
    ORDER BY (moved_to_sponsor_id = p_id) DESC NULLS LAST, created_at
    LIMIT 1 FOR UPDATE;
    v_found := FOUND;

    v_phone := coalesce(nullif(s.whatsapp, ''), nullif(s.phone, ''));
    v_address := nullif(concat_ws(', ', nullif(btrim(s.address), ''), nullif(btrim(s.city), ''), nullif(btrim(s.district), ''), nullif(btrim(s.state), '')), '');
    v_amount := CASE WHEN d ? 'amount' THEN nullif(d->>'amount', '')::numeric ELSE s.sponsorship_amount END;
    v_dob := coalesce(s.dob, (SELECT o.occasion_date FROM special_occasions o WHERE o.sponsor_id = p_id AND o.occasion_type_key = 'self_birthday'
                                AND coalesce(o.active, true) AND o.occasion_date IS NOT NULL ORDER BY o.created_at LIMIT 1));

    IF v_found THEN
      v_old := to_jsonb(m);
      UPDATE monthly_sponsors SET
        name = s.full_name, phone = coalesce(v_phone, phone), dob = coalesce(v_dob, dob), address = coalesce(v_address, address),
        notes = coalesce(s.notes, notes), monthly_amount = CASE WHEN d ? 'amount' THEN v_amount ELSE coalesce(v_amount, monthly_amount) END,
        payment_mode = coalesce(CASE s.payment_mode WHEN 'Bank Transfer' THEN 'Bank' WHEN 'Cash' THEN 'Cash' WHEN 'UPI' THEN 'UPI' END, payment_mode),
        star = coalesce(nullif(d->>'star', '')::int, star), raasi = coalesce(nullif(d->>'raasi', '')::int, raasi),
        payment_day = coalesce(nullif(d->>'payment_day', '')::int, payment_day),
        reminder_recurrence = coalesce(nullif(d->>'reminder_recurrence', ''), reminder_recurrence),
        status = CASE WHEN deleted_at IS NOT NULL THEN coalesce(hidden_state->>'status', status) ELSE status END,
        deleted_at = NULL, deleted_by_name = NULL, moved_at = NULL, moved_to_sponsor_id = NULL, hidden_state = NULL, updated_at = now()
      WHERE id = m.id;
      v_target := m.id;
    ELSE
      INSERT INTO monthly_sponsors (name, phone, dob, address, notes, monthly_amount, payment_mode, star, raasi, payment_day,
                                    reminder_recurrence, start_date, status, sponsor_id, relationship, created_by, created_at)
      VALUES (s.full_name, v_phone, v_dob, v_address, s.notes, v_amount,
              CASE s.payment_mode WHEN 'Bank Transfer' THEN 'Bank' WHEN 'Cash' THEN 'Cash' WHEN 'UPI' THEN 'UPI' END,
              nullif(d->>'star', '')::int, nullif(d->>'raasi', '')::int, nullif(d->>'payment_day', '')::int,
              coalesce(nullif(d->>'reminder_recurrence', ''), 'monthly'),
              coalesce(nullif(d->>'start_date', '')::date, date_trunc('month', v_today)::date),
              CASE WHEN s.status = 'archived' THEN 'stopped' ELSE 'active' END,
              p_id, 'Self', (SELECT id FROM app_users WHERE id = auth.uid()),
              -- The original registration date is kept.
              coalesce(s.created_at, now()))
      RETURNING id INTO v_target;
    END IF;

    -- Family members: update the copy made by an earlier move, else add one.
    FOR f IN SELECT * FROM family_members WHERE sponsor_id = p_id AND deleted_at IS NULL LOOP
      IF NOT f.active THEN
        UPDATE monthly_family_members SET active = false, updated_at = now() WHERE monthly_sponsor_id = v_target AND family_member_id = f.id;
        CONTINUE;
      END IF;
      v_dob := coalesce(f.dob, (SELECT o.occasion_date FROM special_occasions o WHERE o.family_member_id = f.id AND o.occasion_type_key = 'family_birthday'
                                  AND coalesce(o.active, true) AND o.occasion_date IS NOT NULL ORDER BY o.created_at LIMIT 1));
      UPDATE monthly_family_members SET name = f.full_name, relationship = f.relationship, dob = coalesce(v_dob, dob),
             phone = coalesce(nullif(f.whatsapp, ''), nullif(f.phone, ''), phone), notes = coalesce(f.notes, notes),
             gender = coalesce(f.gender, gender), active = true, deleted_at = NULL, updated_at = now()
      WHERE monthly_sponsor_id = v_target AND family_member_id = f.id;
      IF NOT FOUND THEN
        INSERT INTO monthly_family_members (monthly_sponsor_id, family_member_id, name, relationship, dob, phone, notes, gender)
        VALUES (v_target, f.id, f.full_name, f.relationship, v_dob, coalesce(nullif(f.whatsapp, ''), nullif(f.phone, '')), f.notes, f.gender);
      END IF;
    END LOOP;

    -- Message history shows on the monthly record too (the sponsor link is kept).
    UPDATE message_logs SET monthly_sponsor_id = v_target WHERE sponsor_id = p_id AND monthly_sponsor_id IS NULL;

    -- Hide the sponsor; pause their occasions, family and plans (kept, restored on move back).
    PERFORM hide_sponsor_parts(p_id);
    UPDATE sponsors SET deleted_at = now(), moved_at = now(), moved_to_monthly_id = v_target, updated_at = now() WHERE id = p_id;

    SELECT to_jsonb(x) INTO v_new FROM monthly_sponsors x WHERE x.id = v_target;
    PERFORM log_sponsor_action('moved', 'sponsors', p_id, s.full_name, jsonb_build_object(
      'from', 'sponsors', 'to', 'monthly_sponsors', 'target_id', v_target, 'kept', d->'kept', 'carried', d->'carried'));
    PERFORM log_sponsor_action(CASE WHEN v_found THEN 'moved back' ELSE 'moved in' END, 'monthly_sponsors', v_target, s.full_name, jsonb_build_object(
      'from', 'sponsors', 'to', 'monthly_sponsors', 'source_id', p_id, 'changed', row_changes(v_old, v_new)));
    PERFORM refresh_due_reminders();
    RETURN jsonb_build_object('kind', 'monthly', 'id', v_target, 'reused', v_found);

  ELSIF p_kind = 'monthly' THEN
    SELECT * INTO m FROM monthly_sponsors WHERE id = p_id FOR UPDATE;
    IF NOT FOUND OR m.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'This sponsor is no longer in the Monthly Sponsors list.'; END IF;

    -- The same person's Sponsors record: hidden by an earlier move, or already in both lists.
    SELECT * INTO s FROM sponsors
    WHERE moved_to_monthly_id = p_id
       OR (id = m.sponsor_id AND lower(coalesce(m.relationship, '')) = 'self' AND (deleted_at IS NULL OR moved_at IS NOT NULL))
    ORDER BY (moved_to_monthly_id = p_id) DESC NULLS LAST
    LIMIT 1 FOR UPDATE;
    v_found := FOUND;

    v_phone := coalesce(nullif(d->>'whatsapp', ''), nullif(m.phone, ''));
    v_amount := CASE WHEN d ? 'amount' THEN nullif(d->>'amount', '')::numeric ELSE m.monthly_amount END;
    v_category := nullif(d->>'sponsor_category', '');
    IF v_category = 'Monthly' THEN RAISE EXCEPTION 'Choose a category other than Monthly.'; END IF;

    IF v_found THEN
      v_old := to_jsonb(s);
      IF s.moved_at IS NOT NULL THEN PERFORM show_sponsor_parts(s.id); END IF;
      IF coalesce(v_phone, s.whatsapp, s.phone) IS NULL THEN RAISE EXCEPTION 'Mobile (WhatsApp) is needed for Sponsors.'; END IF;
      v_address := nullif(concat_ws(', ', nullif(btrim(s.address), ''), nullif(btrim(s.city), ''), nullif(btrim(s.district), ''), nullif(btrim(s.state), '')), '');
      UPDATE sponsors SET
        full_name = m.name, whatsapp = coalesce(v_phone, whatsapp), dob = coalesce(m.dob, dob),
        address = CASE WHEN nullif(btrim(m.address), '') IS NOT NULL AND m.address IS DISTINCT FROM v_address THEN m.address ELSE address END,
        notes = coalesce(m.notes, notes),
        sponsorship_amount = CASE WHEN d ? 'amount' THEN v_amount ELSE coalesce(v_amount, sponsorship_amount) END,
        payment_mode = coalesce(CASE m.payment_mode WHEN 'Bank' THEN 'Bank Transfer' ELSE m.payment_mode END, payment_mode),
        sponsor_category = coalesce(v_category, CASE WHEN sponsor_category = 'Monthly' THEN 'General' ELSE sponsor_category END, 'General'),
        status = 'active', updated_at = now()
      WHERE id = s.id;
      v_target := s.id;
    ELSE
      IF v_phone IS NULL THEN RAISE EXCEPTION 'Mobile (WhatsApp) is needed for Sponsors.'; END IF;
      IF v_category IS NULL THEN RAISE EXCEPTION 'Choose a category for Sponsors.'; END IF;
      INSERT INTO sponsors (full_name, whatsapp, dob, address, notes, sponsorship_amount, payment_mode, sponsor_category, status, created_by, created_at)
      VALUES (m.name, v_phone, m.dob, nullif(btrim(m.address), ''), m.notes, v_amount,
              CASE m.payment_mode WHEN 'Bank' THEN 'Bank Transfer' ELSE m.payment_mode END, v_category, 'active',
              (SELECT id FROM app_users WHERE id = auth.uid()),
              -- The original registration date is kept.
              coalesce(m.created_at, now()))
      RETURNING id INTO v_target;
    END IF;

    -- Family members: update the person copied by an earlier move, else add one.
    FOR mf IN SELECT * FROM monthly_family_members WHERE monthly_sponsor_id = p_id LOOP
      IF mf.deleted_at IS NOT NULL OR NOT coalesce(mf.active, true) THEN
        IF mf.family_member_id IS NOT NULL THEN
          UPDATE family_members SET active = false, updated_at = now() WHERE id = mf.family_member_id AND sponsor_id = v_target;
        END IF;
        CONTINUE;
      END IF;
      v_fid := NULL;
      IF mf.family_member_id IS NOT NULL THEN
        UPDATE family_members SET full_name = mf.name,
               relationship = CASE WHEN mf.relationship = 'Other' THEN coalesce(nullif(btrim(mf.relationship_other), ''), 'Other') ELSE mf.relationship END,
               dob = coalesce(mf.dob, dob), phone = coalesce(mf.phone, phone), notes = coalesce(mf.notes, notes),
               gender = coalesce(mf.gender, gender), active = true, deleted_at = NULL, updated_at = now()
        WHERE id = mf.family_member_id AND sponsor_id = v_target
        RETURNING id INTO v_fid;
      END IF;
      IF v_fid IS NULL THEN
        INSERT INTO family_members (sponsor_id, full_name, relationship, dob, phone, notes, gender)
        VALUES (v_target, mf.name,
                CASE WHEN mf.relationship = 'Other' THEN coalesce(nullif(btrim(mf.relationship_other), ''), 'Other') ELSE mf.relationship END,
                mf.dob, mf.phone, mf.notes, mf.gender)
        RETURNING id INTO v_fid;
        UPDATE monthly_family_members SET family_member_id = v_fid WHERE id = mf.id;
      END IF;
      -- Sponsors remind birthdays from occasions: one per family member with a date of birth.
      PERFORM ensure_birthday_occasion(v_target, v_fid, mf.name,
        CASE WHEN mf.relationship = 'Other' THEN coalesce(nullif(btrim(mf.relationship_other), ''), 'Other') ELSE mf.relationship END,
        mf.dob, (SELECT reminder_days_before FROM sponsors WHERE id = v_target));
    END LOOP;
    PERFORM ensure_birthday_occasion(v_target, NULL, m.name, 'Self', m.dob, (SELECT reminder_days_before FROM sponsors WHERE id = v_target));

    -- Message history shows on the sponsor too (the monthly link is kept).
    UPDATE message_logs SET sponsor_id = v_target WHERE monthly_sponsor_id = p_id AND sponsor_id IS NULL;

    -- Hide the monthly record (deleted_at hides it everywhere and stops its plans); kept for a move back.
    UPDATE monthly_sponsors SET deleted_at = now(), moved_at = now(), moved_to_sponsor_id = v_target,
           hidden_state = jsonb_build_object('status', status), status = 'stopped',
           sponsor_id = coalesce(sponsor_id, v_target), relationship = CASE WHEN sponsor_id IS NULL THEN 'Self' ELSE relationship END,
           updated_at = now()
    WHERE id = p_id;
    PERFORM drop_pending_reminders(p_id);

    SELECT to_jsonb(x) INTO v_new FROM sponsors x WHERE x.id = v_target;
    PERFORM log_sponsor_action('moved', 'monthly_sponsors', p_id, m.name, jsonb_build_object(
      'from', 'monthly_sponsors', 'to', 'sponsors', 'target_id', v_target, 'kept', d->'kept', 'carried', d->'carried'));
    PERFORM log_sponsor_action(CASE WHEN v_found THEN 'moved back' ELSE 'moved in' END, 'sponsors', v_target, m.name, jsonb_build_object(
      'from', 'monthly_sponsors', 'to', 'sponsors', 'source_id', p_id, 'changed', row_changes(v_old, v_new)));
    PERFORM refresh_due_reminders();
    RETURN jsonb_build_object('kind', 'sponsor', 'id', v_target, 'reused', v_found);
  END IF;

  RAISE EXCEPTION 'Unknown sponsor type: %', p_kind;
END;
$$;
GRANT EXECUTE ON FUNCTION move_sponsor(text, uuid, jsonb) TO authenticated;

-- 4. Soft delete and restore (Admin only) ----------------------------------------------------
CREATE OR REPLACE FUNCTION delete_sponsor(p_kind text, p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s sponsors%ROWTYPE; m monthly_sponsors%ROWTYPE;
BEGIN
  IF current_app_role() IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'Only an admin can delete sponsors.'; END IF;
  PERFORM set_config('app.skip_activity_log', 'on', true);
  IF p_kind = 'sponsor' THEN
    SELECT * INTO s FROM sponsors WHERE id = p_id FOR UPDATE;
    IF NOT FOUND OR s.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'This sponsor is already deleted.'; END IF;
    PERFORM hide_sponsor_parts(p_id);
    UPDATE sponsors SET deleted_at = now(), deleted_by_name = actor_name(), updated_at = now() WHERE id = p_id;
    PERFORM log_sponsor_action('deleted', 'sponsors', p_id, s.full_name,
      jsonb_build_object('donations_kept', (SELECT count(*) FROM donations WHERE sponsor_id = p_id)));
  ELSIF p_kind = 'monthly' THEN
    SELECT * INTO m FROM monthly_sponsors WHERE id = p_id FOR UPDATE;
    IF NOT FOUND OR m.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'This sponsor is already deleted.'; END IF;
    -- deleted_at / Stopped also switch their plans off (trigger from migration 00036).
    UPDATE monthly_sponsors SET deleted_at = now(), deleted_by_name = actor_name(), hidden_state = jsonb_build_object('status', status),
           status = 'stopped', updated_at = now() WHERE id = p_id;
    PERFORM drop_pending_reminders(p_id);
    PERFORM log_sponsor_action('deleted', 'monthly_sponsors', p_id, m.name,
      jsonb_build_object('donations_kept', (SELECT count(*) FROM donations WHERE monthly_sponsor_id = p_id)));
  ELSE
    RAISE EXCEPTION 'Unknown sponsor type: %', p_kind;
  END IF;
END;
$$;
GRANT EXECUTE ON FUNCTION delete_sponsor(text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION restore_sponsor(p_kind text, p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s sponsors%ROWTYPE; m monthly_sponsors%ROWTYPE;
BEGIN
  IF current_app_role() IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'Only an admin can restore sponsors.'; END IF;
  PERFORM set_config('app.skip_activity_log', 'on', true);
  IF p_kind = 'sponsor' THEN
    SELECT * INTO s FROM sponsors WHERE id = p_id FOR UPDATE;
    IF NOT FOUND OR s.deleted_at IS NULL THEN RAISE EXCEPTION 'This sponsor is not deleted.'; END IF;
    IF s.moved_at IS NOT NULL THEN RAISE EXCEPTION 'This sponsor was moved to Monthly Sponsors; move them back from there.'; END IF;
    PERFORM show_sponsor_parts(p_id);
    PERFORM log_sponsor_action('restored', 'sponsors', p_id, s.full_name, NULL);
  ELSIF p_kind = 'monthly' THEN
    SELECT * INTO m FROM monthly_sponsors WHERE id = p_id FOR UPDATE;
    IF NOT FOUND OR m.deleted_at IS NULL THEN RAISE EXCEPTION 'This sponsor is not deleted.'; END IF;
    IF m.moved_at IS NOT NULL THEN RAISE EXCEPTION 'This sponsor was moved to Sponsors; move them back from there.'; END IF;
    UPDATE monthly_sponsors SET status = coalesce(hidden_state->>'status', status), deleted_at = NULL, deleted_by_name = NULL,
           hidden_state = NULL, updated_at = now() WHERE id = p_id;
    PERFORM log_sponsor_action('restored', 'monthly_sponsors', p_id, m.name, NULL);
  ELSE
    RAISE EXCEPTION 'Unknown sponsor type: %', p_kind;
  END IF;
  PERFORM refresh_due_reminders();
END;
$$;
GRANT EXECUTE ON FUNCTION restore_sponsor(text, uuid) TO authenticated;

-- The older monthly restore (Recycle bin) never restores a moved record.
CREATE OR REPLACE FUNCTION restore_monthly_sponsor(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM restore_sponsor('monthly', p_id);
END;
$$;
GRANT EXECUTE ON FUNCTION restore_monthly_sponsor(uuid) TO authenticated;

-- Staff can refresh reminders after changing a category (same window as the dashboard).
GRANT EXECUTE ON FUNCTION refresh_due_reminders() TO authenticated;

-- 5. Activity log: skip rows written inside a move / delete / restore (one entry is written for those),
--    and name soft deletes of sponsors too.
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
  IF coalesce(current_setting('app.skip_activity_log', true), '') = 'on' THEN RETURN coalesce(NEW, OLD); END IF;
  IF TG_OP = 'UPDATE' THEN
    FOR k IN SELECT jsonb_object_keys(n) LOOP
      CONTINUE WHEN k IN ('updated_at', 'created_at', 'hidden_state');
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
      CASE WHEN TG_TABLE_NAME IN ('monthly_sponsors', 'sponsors') AND (o->>'deleted_at') IS NULL AND (n->>'deleted_at') IS NOT NULL THEN 'deleted'
           WHEN TG_TABLE_NAME IN ('monthly_sponsors', 'sponsors') AND (o->>'deleted_at') IS NOT NULL AND (n->>'deleted_at') IS NULL THEN 'restored'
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

-- 6. Category change: an occasion whose type or date changed loses its pending reminders;
--    the next generate run (the app calls it right after the change) makes them again.
CREATE OR REPLACE FUNCTION drop_occasion_pending_reminders() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.occasion_type_key IS DISTINCT FROM OLD.occasion_type_key OR NEW.occasion_type IS DISTINCT FROM OLD.occasion_type
     OR NEW.occasion_date IS DISTINCT FROM OLD.occasion_date OR NEW.yearly_dates IS DISTINCT FROM OLD.yearly_dates
     OR NEW.person_name IS DISTINCT FROM OLD.person_name OR NEW.family_member_id IS DISTINCT FROM OLD.family_member_id THEN
    DELETE FROM due_reminders WHERE occasion_id = NEW.id AND status = 'pending';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_occasion_drop_pending ON special_occasions;
CREATE TRIGGER trg_occasion_drop_pending
  AFTER UPDATE ON special_occasions
  FOR EACH ROW EXECUTE FUNCTION drop_occasion_pending_reminders();

-- 7. Reminders skip deleted and moved sponsors (same function as migration 00038, plus deleted_at checks).
CREATE OR REPLACE FUNCTION generate_due_reminders(p_from date, p_to date)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  created int := 0;
  n int;
BEGIN
  -- Pending reminders of plans that were stopped, or whose day of month changed, go.
  DELETE FROM due_reminders r USING sponsorship_plans p
  WHERE r.plan_id = p.id AND r.status = 'pending' AND r.due_date BETWEEN p_from AND p_to
    AND (NOT p.active OR (p.plan_type = 'fixed_day' AND extract(day FROM r.due_date)::int
         <> least(p.day_of_month, extract(day FROM (date_trunc('month', r.due_date) + interval '1 month - 1 day'))::int)));
  -- Pending reminders of occasions switched off go.
  DELETE FROM due_reminders r USING special_occasions o
  WHERE r.occasion_id = o.id AND r.status = 'pending' AND r.due_date BETWEEN p_from AND p_to AND (NOT o.remind OR NOT coalesce(o.active, true));

  -- a) Day-of-month plans.
  INSERT INTO due_reminders (monthly_sponsor_id, sponsor_id, owner_id, plan_id, reason_key, reason_label, due_date, amount, status, donation_id, donated_at)
  SELECT p.monthly_sponsor_id, p.sponsor_id, coalesce(p.monthly_sponsor_id, p.sponsor_id), p.id, 'fixed_day', 'Monthly Sponsorship', d.due, p.expected_amount,
         CASE WHEN dn.id IS NULL THEN 'pending' ELSE 'donated' END, dn.id, CASE WHEN dn.id IS NULL THEN NULL ELSE now() END
  FROM sponsorship_plans p
  CROSS JOIN LATERAL (
    SELECT (m + (least(coalesce(p.day_of_month, 1), extract(day FROM (m + interval '1 month - 1 day'))::int) - 1))::date AS due
    FROM generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') AS g(mm)
    CROSS JOIN LATERAL (SELECT mm::date AS m) x
  ) d
  LEFT JOIN monthly_sponsors ms ON ms.id = p.monthly_sponsor_id
  LEFT JOIN sponsors sp ON sp.id = p.sponsor_id
  LEFT JOIN LATERAL (
    SELECT x.id FROM donations x
    WHERE p.monthly_sponsor_id IS NOT NULL AND x.monthly_sponsor_id = p.monthly_sponsor_id
      AND x.donation_date >= date_trunc('month', d.due) AND x.donation_date < date_trunc('month', d.due) + interval '1 month'
    ORDER BY x.donation_date LIMIT 1
  ) dn ON true
  WHERE p.active AND p.plan_type = 'fixed_day'
    AND d.due BETWEEN p_from AND p_to
    AND (p.start_date IS NULL OR d.due >= date_trunc('month', p.start_date)) AND (p.end_date IS NULL OR d.due <= p.end_date)
    AND (ms.id IS NULL OR (ms.status = 'active' AND ms.deleted_at IS NULL))
    AND (sp.id IS NULL OR (coalesce(sp.status, 'active') = 'active' AND sp.deleted_at IS NULL))
  ON CONFLICT (owner_id, reason_key, beneficiary_key, due_date) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT; created := created + n;

  -- b) Special-day plans (Amavasai, Pournami, Ekadashi, Pradosham, …) on the Star Calendar's dates.
  INSERT INTO due_reminders (monthly_sponsor_id, sponsor_id, owner_id, plan_id, observance_id, reason_key, reason_label, due_date, amount)
  SELECT p.monthly_sponsor_id, p.sponsor_id, coalesce(p.monthly_sponsor_id, p.sponsor_id), p.id, o.id, p.plan_type, o.event_en,
         coalesce(o.override_date, o.date), p.expected_amount
  FROM sponsorship_plans p
  JOIN monthly_observances o ON o.event_key = p.plan_type AND NOT o.is_hidden
  LEFT JOIN monthly_sponsors ms ON ms.id = p.monthly_sponsor_id
  LEFT JOIN sponsors sp ON sp.id = p.sponsor_id
  WHERE p.active AND p.plan_type <> 'fixed_day'
    AND coalesce(o.override_date, o.date) BETWEEN p_from AND p_to
    AND (p.start_date IS NULL OR coalesce(o.override_date, o.date) >= p.start_date) AND (p.end_date IS NULL OR coalesce(o.override_date, o.date) <= p.end_date)
    AND (p.paksha = 'both' OR p.plan_type IN ('amavasai', 'pournami') OR paksha_on(coalesce(o.override_date, o.date)) IS NULL
         OR paksha_on(coalesce(o.override_date, o.date)) = p.paksha)
    AND (ms.id IS NULL OR (ms.status = 'active' AND ms.deleted_at IS NULL))
    AND (sp.id IS NULL OR (coalesce(sp.status, 'active') = 'active' AND sp.deleted_at IS NULL))
  ON CONFLICT (owner_id, reason_key, beneficiary_key, due_date) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT; created := created + n;

  -- c) Regular sponsors' occasions (yearly, or once) with reminders on: birthdays, anniversaries, memorial days.
  --    The occasion's own "days before" and, when chosen, the family member's phone.
  INSERT INTO due_reminders (sponsor_id, owner_id, occasion_id, reason_key, reason_label, beneficiary_name, beneficiary_member_id,
                             beneficiary_relation, beneficiary_key, due_date, lead_days, recipient_phone)
  SELECT o.sponsor_id, o.sponsor_id, o.id, coalesce(nullif(o.occasion_type_key, ''), lower(regexp_replace(o.occasion_type, '[^A-Za-z]+', '_', 'g'))),
         o.occasion_type, o.person_name, o.family_member_id, nullif(btrim(o.relationship), ''),
         coalesce(o.family_member_id::text, lower(btrim(coalesce(o.person_name, '')))), d.due,
         (SELECT max(x) FROM unnest(o.remind_days_before) AS x WHERE x BETWEEN 0 AND 30),
         CASE WHEN o.send_to_member THEN nullif(coalesce(nullif(fm.whatsapp, ''), fm.phone), '') END
  FROM special_occasions o
  JOIN sponsors sp ON sp.id = o.sponsor_id AND coalesce(sp.status, 'active') = 'active' AND sp.deleted_at IS NULL
  LEFT JOIN family_members fm ON fm.id = o.family_member_id
  CROSS JOIN LATERAL (
    -- Star / thithi occasions keep a date per year (yearly_dates); only those are used.
    SELECT CASE
             WHEN o.yearly_dates IS NOT NULL AND o.yearly_dates <> '{}'::jsonb THEN (o.yearly_dates->>y::text)::date
             ELSE make_date(y, extract(month FROM o.occasion_date)::int,
                            least(extract(day FROM o.occasion_date)::int,
                                  extract(day FROM (make_date(y, extract(month FROM o.occasion_date)::int, 1) + interval '1 month - 1 day'))::int))
           END AS due
    FROM generate_series(extract(year FROM p_from)::int, extract(year FROM p_to)::int) AS y
    WHERE coalesce(o.recurrence, CASE WHEN o.recurring_yearly THEN 'yearly' ELSE 'none' END) = 'yearly'
    UNION
    SELECT o.occasion_date WHERE coalesce(o.recurrence, CASE WHEN o.recurring_yearly THEN 'yearly' ELSE 'none' END) = 'none'
  ) d
  WHERE coalesce(o.active, true) AND o.remind AND d.due IS NOT NULL AND d.due BETWEEN p_from AND p_to
    AND (fm.id IS NULL OR (fm.active AND fm.deleted_at IS NULL))
  ON CONFLICT (owner_id, reason_key, beneficiary_key, due_date) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT; created := created + n;

  -- d) Monthly sponsors' family members: birthday from the date of birth, every year (contact: the family head).
  INSERT INTO due_reminders (monthly_sponsor_id, owner_id, reason_key, reason_label, beneficiary_name, beneficiary_member_id,
                             beneficiary_relation, beneficiary_key, due_date)
  SELECT m.monthly_sponsor_id, m.monthly_sponsor_id, 'birthday', 'Birthday', m.name, m.id,
         CASE WHEN m.relationship = 'Other' THEN coalesce(nullif(btrim(m.relationship_other), ''), 'Other') ELSE m.relationship END,
         m.id::text, d.due
  FROM monthly_family_members m
  JOIN monthly_sponsors ms ON ms.id = m.monthly_sponsor_id AND ms.status = 'active' AND ms.deleted_at IS NULL
  CROSS JOIN LATERAL (
    SELECT make_date(y, extract(month FROM m.dob)::int,
                     least(extract(day FROM m.dob)::int,
                           extract(day FROM (make_date(y, extract(month FROM m.dob)::int, 1) + interval '1 month - 1 day'))::int)) AS due
    FROM generate_series(extract(year FROM p_from)::int, extract(year FROM p_to)::int) AS y
  ) d
  WHERE m.dob IS NOT NULL AND m.active AND m.deleted_at IS NULL AND d.due BETWEEN p_from AND p_to
  ON CONFLICT (owner_id, reason_key, beneficiary_key, due_date) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT; created := created + n;

  RETURN created;
END;
$$;
GRANT EXECUTE ON FUNCTION generate_due_reminders(date, date) TO authenticated;

SELECT 'before' AS run, sponsors, monthly_sponsors, donations, donations_total, family_members, monthly_family_members, occasions FROM _counts_00040
UNION ALL
SELECT 'after', (SELECT count(*) FROM sponsors), (SELECT count(*) FROM monthly_sponsors), (SELECT count(*) FROM donations),
       (SELECT coalesce(sum(amount), 0) FROM donations), (SELECT count(*) FROM family_members), (SELECT count(*) FROM monthly_family_members),
       (SELECT count(*) FROM special_occasions);

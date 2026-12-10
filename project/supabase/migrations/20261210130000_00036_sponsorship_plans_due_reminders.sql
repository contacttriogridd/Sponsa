-- ============================================================
-- Sponsorship plans + one reminders table for plans AND occasions.
--
-- 1. sponsorship_plans: a sponsor's recurring commitments — 'fixed_day'
--    (day of month) or a special day type ('amavasai', 'pournami', 'ekadashi',
--    'pradosham', …) with amount, paksha, start/end, active. Several per sponsor.
--    Monthly sponsors' plans are kept in step with the sponsor form (payment
--    day, Monthly reminder, Monthly Event list) by a trigger (source
--    'sponsor_form'); backfilled for every monthly sponsor now.
-- 2. due_reminders: ONE reminder per sponsor + reason + beneficiary + date
--    (unique), from plans and from regular sponsors' occasions (birthdays,
--    anniversaries, memorial days). Status pending → sent → donated, or skipped.
--    This month's rows from monthly_due_reminders (00034) are copied in with
--    their status; that table is kept, not changed.
-- 3. generate_due_reminders(from, to): creates missing reminders, never
--    duplicates; run by the 6:00 AM IST cron and on dashboard load.
-- 4. A donation recorded from a reminder (donations.reminder_id), or a
--    monthly sponsor's donation in the month of a day-of-month reminder, marks
--    it "Donation Received".
-- 5. A Star Calendar date that is moved moves its pending reminders; a hidden
--    date removes its pending (never sent) reminders.
--
-- Additive and safe to run again. Ends with before/after counts.
-- ============================================================

CREATE TEMP TABLE IF NOT EXISTS _counts_00036 AS
  SELECT (SELECT count(*) FROM monthly_sponsors) AS monthly_sponsors, (SELECT count(*) FROM sponsors) AS sponsors,
         (SELECT count(*) FROM donations) AS donations, (SELECT count(*) FROM monthly_due_reminders) AS monthly_due_reminders,
         (SELECT count(*) FROM special_occasions) AS special_occasions;

-- 1. Plans --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sponsorship_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  monthly_sponsor_id uuid REFERENCES monthly_sponsors(id) ON DELETE CASCADE,
  sponsor_id uuid REFERENCES sponsors(id) ON DELETE CASCADE,
  plan_type text NOT NULL CHECK (plan_type ~ '^[a-z_]+$'),
  day_of_month int CHECK (day_of_month BETWEEN 1 AND 31),
  paksha text NOT NULL DEFAULT 'both' CHECK (paksha IN ('both', 'valarpirai', 'theipirai')),
  expected_amount numeric(12, 2),
  start_date date,
  end_date date,
  active boolean NOT NULL DEFAULT true,
  source text NOT NULL DEFAULT 'app' CHECK (source IN ('sponsor_form', 'app')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(monthly_sponsor_id, sponsor_id) = 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS sponsorship_plans_form_unique ON sponsorship_plans (monthly_sponsor_id, plan_type) WHERE source = 'sponsor_form';

ALTER TABLE sponsorship_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sponsorship_plans_select" ON sponsorship_plans;
CREATE POLICY "sponsorship_plans_select" ON sponsorship_plans FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "sponsorship_plans_write" ON sponsorship_plans;
CREATE POLICY "sponsorship_plans_write" ON sponsorship_plans FOR ALL TO authenticated
  USING (current_app_role() IN ('admin', 'collector')) WITH CHECK (current_app_role() IN ('admin', 'collector'));

-- Plans from the monthly sponsor form: payment day / Monthly reminder / Monthly Event list.
CREATE OR REPLACE FUNCTION sync_monthly_sponsor_plans(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s monthly_sponsors%ROWTYPE;
  ev jsonb;
  keep text[] := ARRAY[]::text[];
  is_active boolean;
  rec text;
BEGIN
  SELECT * INTO s FROM monthly_sponsors WHERE id = p_id;
  IF NOT FOUND THEN RETURN; END IF;
  is_active := s.status = 'active' AND s.deleted_at IS NULL;
  rec := coalesce(s.reminder_recurrence, 'monthly');

  IF rec = 'monthly' THEN
    INSERT INTO sponsorship_plans (monthly_sponsor_id, plan_type, day_of_month, expected_amount, start_date, active, source)
    VALUES (s.id, 'fixed_day', coalesce(s.payment_day, extract(day FROM s.start_date)::int, 1), s.monthly_amount, s.start_date, is_active, 'sponsor_form')
    ON CONFLICT (monthly_sponsor_id, plan_type) WHERE source = 'sponsor_form' DO UPDATE
      SET day_of_month = EXCLUDED.day_of_month, expected_amount = EXCLUDED.expected_amount, start_date = EXCLUDED.start_date,
          active = EXCLUDED.active, updated_at = now();
    keep := array_append(keep, 'fixed_day'::text);
  ELSE
    INSERT INTO sponsorship_plans (monthly_sponsor_id, plan_type, expected_amount, start_date, active, source)
    VALUES (s.id, rec, s.monthly_amount, s.start_date, is_active, 'sponsor_form')
    ON CONFLICT (monthly_sponsor_id, plan_type) WHERE source = 'sponsor_form' DO UPDATE
      SET expected_amount = EXCLUDED.expected_amount, start_date = EXCLUDED.start_date, active = EXCLUDED.active, updated_at = now();
    keep := array_append(keep, rec);
  END IF;

  FOR ev IN SELECT * FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.sponsor_events) = 'array' THEN s.sponsor_events ELSE '[]'::jsonb END)
  LOOP
    CONTINUE WHEN coalesce(ev->>'event_key', '') !~ '^[a-z_]+$';
    INSERT INTO sponsorship_plans (monthly_sponsor_id, plan_type, paksha, expected_amount, start_date, active, source)
    VALUES (s.id, ev->>'event_key',
            CASE WHEN ev->>'paksha' IN ('valarpirai', 'theipirai') THEN ev->>'paksha' ELSE 'both' END,
            coalesce(nullif(ev->>'amount', '')::numeric, s.monthly_amount), s.start_date, is_active, 'sponsor_form')
    ON CONFLICT (monthly_sponsor_id, plan_type) WHERE source = 'sponsor_form' DO UPDATE
      SET paksha = EXCLUDED.paksha, expected_amount = EXCLUDED.expected_amount, start_date = EXCLUDED.start_date,
          active = EXCLUDED.active, updated_at = now();
    keep := array_append(keep, ev->>'event_key');
  END LOOP;

  UPDATE sponsorship_plans SET active = false, updated_at = now()
  WHERE monthly_sponsor_id = s.id AND source = 'sponsor_form' AND active AND NOT (plan_type = ANY (keep));
END;
$$;

CREATE OR REPLACE FUNCTION trg_sync_monthly_sponsor_plans() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM sync_monthly_sponsor_plans(NEW.id);
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_monthly_sponsor_plans ON monthly_sponsors;
CREATE TRIGGER trg_monthly_sponsor_plans
  AFTER INSERT OR UPDATE OF payment_day, reminder_recurrence, sponsor_events, monthly_amount, status, start_date, deleted_at ON monthly_sponsors
  FOR EACH ROW EXECUTE FUNCTION trg_sync_monthly_sponsor_plans();

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM monthly_sponsors LOOP PERFORM sync_monthly_sponsor_plans(r.id); END LOOP;
END $$;

-- 2. Reminders --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS due_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  monthly_sponsor_id uuid REFERENCES monthly_sponsors(id) ON DELETE CASCADE,
  sponsor_id uuid REFERENCES sponsors(id) ON DELETE CASCADE,
  -- coalesce(monthly_sponsor_id, sponsor_id): who the reminder goes to.
  owner_id uuid NOT NULL,
  plan_id uuid REFERENCES sponsorship_plans(id) ON DELETE SET NULL,
  occasion_id uuid REFERENCES special_occasions(id) ON DELETE SET NULL,
  observance_id uuid REFERENCES monthly_observances(id) ON DELETE SET NULL,
  reason_key text NOT NULL,
  reason_label text,
  beneficiary_name text,
  beneficiary_member_id uuid,
  beneficiary_relation text,
  -- beneficiary_member_id, else the lower-case name, else '' (part of the unique key).
  beneficiary_key text NOT NULL DEFAULT '',
  due_date date NOT NULL,
  amount numeric(12, 2),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'donated', 'skipped')),
  channel text,
  language text,
  message text,
  sent_at timestamptz,
  sent_by uuid,
  sent_by_name text,
  send_count int NOT NULL DEFAULT 0,
  donation_id uuid REFERENCES donations(id) ON DELETE SET NULL,
  donated_at timestamptz,
  skipped_at timestamptz,
  skipped_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(monthly_sponsor_id, sponsor_id) = 1),
  UNIQUE (owner_id, reason_key, beneficiary_key, due_date)
);
CREATE INDEX IF NOT EXISTS idx_due_reminders_due ON due_reminders (due_date, status);
CREATE INDEX IF NOT EXISTS idx_due_reminders_observance ON due_reminders (observance_id) WHERE observance_id IS NOT NULL;

ALTER TABLE due_reminders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "due_reminders_select" ON due_reminders;
CREATE POLICY "due_reminders_select" ON due_reminders FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "due_reminders_insert" ON due_reminders;
CREATE POLICY "due_reminders_insert" ON due_reminders FOR INSERT TO authenticated
  WITH CHECK (current_app_role() IN ('admin', 'collector'));
DROP POLICY IF EXISTS "due_reminders_update" ON due_reminders;
CREATE POLICY "due_reminders_update" ON due_reminders FOR UPDATE TO authenticated
  USING (current_app_role() IN ('admin', 'collector')) WITH CHECK (current_app_role() IN ('admin', 'collector'));
DROP POLICY IF EXISTS "due_reminders_delete" ON due_reminders;
CREATE POLICY "due_reminders_delete" ON due_reminders FOR DELETE TO authenticated USING (current_app_role() = 'admin');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'donations_reminder_id_fkey') THEN
    ALTER TABLE donations ADD CONSTRAINT donations_reminder_id_fkey FOREIGN KEY (reminder_id) REFERENCES due_reminders(id) ON DELETE SET NULL;
  END IF;
END $$;

-- Copy the reminders made by 00034 (status kept).
INSERT INTO due_reminders (monthly_sponsor_id, owner_id, plan_id, reason_key, reason_label, due_date, status, channel, language, message,
                           sent_at, sent_by, sent_by_name, send_count, donation_id, donated_at, created_at)
SELECT r.monthly_sponsor_id, r.monthly_sponsor_id,
       (SELECT p.id FROM sponsorship_plans p WHERE p.monthly_sponsor_id = r.monthly_sponsor_id AND p.source = 'sponsor_form'
          AND p.plan_type = CASE WHEN r.basis = 'monthly' THEN 'fixed_day' ELSE r.basis END LIMIT 1),
       CASE WHEN r.basis = 'monthly' THEN 'fixed_day' ELSE r.basis END,
       CASE r.basis WHEN 'monthly' THEN 'Monthly Sponsorship' WHEN 'amavasai' THEN 'Amavasai' ELSE 'Pournami' END,
       r.due_date, r.status, r.channel, r.language, r.message, r.sent_at, r.sent_by, r.sent_by_name, r.send_count, r.donation_id, r.donated_at, r.created_at
FROM monthly_due_reminders r
ON CONFLICT (owner_id, reason_key, beneficiary_key, due_date) DO NOTHING;

-- 3. Generator ----------------------------------------------------------------------
-- வளர்பிறை when the last Amavasai / Pournami before `d` was Amavasai.
CREATE OR REPLACE FUNCTION paksha_on(d date) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE (SELECT x.event_key FROM monthly_observances x
               WHERE x.event_key IN ('amavasai', 'pournami') AND NOT x.is_hidden AND coalesce(x.override_date, x.date) < d
               ORDER BY coalesce(x.override_date, x.date) DESC LIMIT 1)
    WHEN 'amavasai' THEN 'valarpirai' WHEN 'pournami' THEN 'theipirai' END
$$;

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
    AND (sp.id IS NULL OR coalesce(sp.status, 'active') = 'active')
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
    AND (sp.id IS NULL OR coalesce(sp.status, 'active') = 'active')
  ON CONFLICT (owner_id, reason_key, beneficiary_key, due_date) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT; created := created + n;

  -- c) Regular sponsors' occasions (yearly, or once): birthdays, anniversaries, memorial days.
  INSERT INTO due_reminders (sponsor_id, owner_id, occasion_id, reason_key, reason_label, beneficiary_name, beneficiary_member_id,
                             beneficiary_relation, beneficiary_key, due_date)
  SELECT o.sponsor_id, o.sponsor_id, o.id, coalesce(nullif(o.occasion_type_key, ''), lower(regexp_replace(o.occasion_type, '[^A-Za-z]+', '_', 'g'))),
         o.occasion_type, o.person_name, o.family_member_id, nullif(btrim(o.relationship), ''),
         coalesce(o.family_member_id::text, lower(btrim(coalesce(o.person_name, '')))), d.due
  FROM special_occasions o
  JOIN sponsors sp ON sp.id = o.sponsor_id AND coalesce(sp.status, 'active') = 'active'
  CROSS JOIN LATERAL (
    -- Star / thithi occasions keep a date per year (yearly_dates); only those are used.
    SELECT CASE
             WHEN o.yearly_dates IS NOT NULL AND o.yearly_dates <> '{}'::jsonb THEN (o.yearly_dates->>y::text)::date
             ELSE make_date(y, extract(month FROM o.occasion_date)::int,
                            least(extract(day FROM o.occasion_date)::int,
                                  extract(day FROM (make_date(y, extract(month FROM o.occasion_date)::int, 1) + interval '1 month - 1 day'))::int))
           END AS due
    FROM generate_series(extract(year FROM p_from)::int, extract(year FROM p_to)::int) AS y
    -- Same rule as the app (lib/recurrence occasionEvent): recurrence, else recurring_yearly.
    WHERE coalesce(o.recurrence, CASE WHEN o.recurring_yearly THEN 'yearly' ELSE 'none' END) = 'yearly'
    UNION
    SELECT o.occasion_date WHERE coalesce(o.recurrence, CASE WHEN o.recurring_yearly THEN 'yearly' ELSE 'none' END) = 'none'
  ) d
  WHERE coalesce(o.active, true) AND d.due IS NOT NULL AND d.due BETWEEN p_from AND p_to
  ON CONFLICT (owner_id, reason_key, beneficiary_key, due_date) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT; created := created + n;

  RETURN created;
END;
$$;
GRANT EXECUTE ON FUNCTION generate_due_reminders(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION paksha_on(date) TO authenticated;

-- 4. Donation Received --------------------------------------------------------------
CREATE OR REPLACE FUNCTION mark_due_reminder_donated() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(NEW.received, true) THEN
    IF NEW.reminder_id IS NOT NULL THEN
      UPDATE due_reminders SET status = 'donated', donation_id = NEW.id, donated_at = now(), updated_at = now()
      WHERE id = NEW.reminder_id AND status <> 'donated';
    END IF;
    IF NEW.monthly_sponsor_id IS NOT NULL AND NEW.donation_date IS NOT NULL THEN
      UPDATE due_reminders SET status = 'donated', donation_id = NEW.id, donated_at = now(), updated_at = now()
      WHERE monthly_sponsor_id = NEW.monthly_sponsor_id AND reason_key = 'fixed_day' AND status IN ('pending', 'sent')
        AND due_date >= date_trunc('month', NEW.donation_date) AND due_date < date_trunc('month', NEW.donation_date) + interval '1 month';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_mark_due_reminder_donated ON donations;
CREATE TRIGGER trg_mark_due_reminder_donated
  AFTER INSERT OR UPDATE OF reminder_id, monthly_sponsor_id, donation_date, received ON donations
  FOR EACH ROW EXECUTE FUNCTION mark_due_reminder_donated();

-- 5. Star Calendar date moved / hidden ------------------------------------------------
CREATE OR REPLACE FUNCTION move_due_reminders_with_observance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_date date := coalesce(NEW.override_date, NEW.date);
BEGIN
  IF NEW.is_hidden THEN
    DELETE FROM due_reminders WHERE observance_id = NEW.id AND status = 'pending';
  ELSIF new_date IS DISTINCT FROM coalesce(OLD.override_date, OLD.date) THEN
    UPDATE due_reminders r SET due_date = new_date, updated_at = now()
    WHERE r.observance_id = NEW.id AND r.status = 'pending'
      AND NOT EXISTS (SELECT 1 FROM due_reminders x WHERE x.owner_id = r.owner_id AND x.reason_key = r.reason_key
                        AND x.beneficiary_key = r.beneficiary_key AND x.due_date = new_date);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_move_due_reminders ON monthly_observances;
CREATE TRIGGER trg_move_due_reminders
  AFTER UPDATE OF override_date, is_hidden, date ON monthly_observances
  FOR EACH ROW EXECUTE FUNCTION move_due_reminders_with_observance();

-- Reminders from two weeks ago to the end of next month (IST), now.
SELECT generate_due_reminders(
  ((now() AT TIME ZONE 'Asia/Kolkata')::date - 14),
  (date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata')) + interval '2 months - 1 day')::date
) AS reminders_created;

SELECT 'before' AS run, monthly_sponsors, sponsors, donations, monthly_due_reminders, special_occasions, NULL::bigint AS plans, NULL::bigint AS due_reminders FROM _counts_00036
UNION ALL
SELECT 'after', (SELECT count(*) FROM monthly_sponsors), (SELECT count(*) FROM sponsors), (SELECT count(*) FROM donations),
       (SELECT count(*) FROM monthly_due_reminders), (SELECT count(*) FROM special_occasions),
       (SELECT count(*) FROM sponsorship_plans), (SELECT count(*) FROM due_reminders);

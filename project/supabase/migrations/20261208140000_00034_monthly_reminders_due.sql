-- ============================================================
-- Monthly Reminders Due (automatic monthly reminders for monthly sponsors)
-- and Amavasai / Pournami sponsors on the dashboard.
--
-- 1. monthly_sponsors.reminder_recurrence: 'monthly' (on the payment day),
--    'amavasai' or 'pournami' (on that month's date from the Star Calendar's
--    monthly_observances, admin overrides applied). Backfilled: sponsors whose
--    Monthly Event list has Amavasai / Pournami get that; everyone else 'monthly'.
-- 2. organization_settings.lunar_reminder_days (default 2): Amavasai / Pournami
--    reminders show this many days before the date.
-- 3. monthly_sponsor_reminders: ONE row per sponsor per month
--    (UNIQUE monthly_sponsor_id, year, month), status
--    pending → sent (sent_at, sent_by_name) → donated (Donation Received).
-- 4. generate_monthly_reminders(month): creates the month's pending rows,
--    never duplicates; run by the daily cron and on dashboard load.
-- 5. A donation recorded for a monthly sponsor marks that month's reminder
--    "Donation Received" automatically.
-- Also: monthly_sponsors.created_at backfilled from start_date where empty
-- (Monthly Sponsors list order).
--
-- Additive and safe to run again.
-- ============================================================

-- 1. Recurrence -------------------------------------------------------------
ALTER TABLE monthly_sponsors ADD COLUMN IF NOT EXISTS reminder_recurrence text NOT NULL DEFAULT 'monthly';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'monthly_sponsors_reminder_recurrence_check') THEN
    ALTER TABLE monthly_sponsors ADD CONSTRAINT monthly_sponsors_reminder_recurrence_check
      CHECK (reminder_recurrence IN ('monthly', 'amavasai', 'pournami'));
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'monthly_sponsors' AND column_name = 'sponsor_events') THEN
    UPDATE monthly_sponsors SET reminder_recurrence = 'amavasai'
    WHERE reminder_recurrence = 'monthly' AND payment_day IS NULL
      AND sponsor_events @> '[{"event_key": "amavasai"}]'::jsonb;
    UPDATE monthly_sponsors SET reminder_recurrence = 'pournami'
    WHERE reminder_recurrence = 'monthly' AND payment_day IS NULL
      AND sponsor_events @> '[{"event_key": "pournami"}]'::jsonb;
  END IF;
END $$;

UPDATE monthly_sponsors SET created_at = coalesce(start_date::timestamptz, now()) WHERE created_at IS NULL;

-- 2. Lead days for Amavasai / Pournami --------------------------------------
ALTER TABLE organization_settings
  ADD COLUMN IF NOT EXISTS lunar_reminder_days int NOT NULL DEFAULT 2 CHECK (lunar_reminder_days BETWEEN 0 AND 15);

-- 3. One reminder per sponsor per month --------------------------------------
CREATE TABLE IF NOT EXISTS monthly_sponsor_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  monthly_sponsor_id uuid NOT NULL REFERENCES monthly_sponsors(id) ON DELETE CASCADE,
  year int NOT NULL,
  month int NOT NULL CHECK (month BETWEEN 1 AND 12),
  due_date date NOT NULL,
  basis text NOT NULL DEFAULT 'monthly' CHECK (basis IN ('monthly', 'amavasai', 'pournami')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'donated')),
  channel text,
  language text,
  message text,
  sent_at timestamptz,
  sent_by uuid,
  sent_by_name text,
  send_count int NOT NULL DEFAULT 0,
  donation_id uuid REFERENCES donations(id) ON DELETE SET NULL,
  donated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (monthly_sponsor_id, year, month)
);
CREATE INDEX IF NOT EXISTS idx_monthly_sponsor_reminders_due ON monthly_sponsor_reminders (due_date, status);

ALTER TABLE monthly_sponsor_reminders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "monthly_sponsor_reminders_select" ON monthly_sponsor_reminders;
CREATE POLICY "monthly_sponsor_reminders_select" ON monthly_sponsor_reminders FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "monthly_sponsor_reminders_insert" ON monthly_sponsor_reminders;
CREATE POLICY "monthly_sponsor_reminders_insert" ON monthly_sponsor_reminders FOR INSERT TO authenticated
  WITH CHECK (current_app_role() IN ('admin', 'collector'));
DROP POLICY IF EXISTS "monthly_sponsor_reminders_update" ON monthly_sponsor_reminders;
CREATE POLICY "monthly_sponsor_reminders_update" ON monthly_sponsor_reminders FOR UPDATE TO authenticated
  USING (current_app_role() IN ('admin', 'collector')) WITH CHECK (current_app_role() IN ('admin', 'collector'));
DROP POLICY IF EXISTS "monthly_sponsor_reminders_delete" ON monthly_sponsor_reminders;
CREATE POLICY "monthly_sponsor_reminders_delete" ON monthly_sponsor_reminders FOR DELETE TO authenticated
  USING (current_app_role() = 'admin');

-- 4. Generator ----------------------------------------------------------------
-- The due date for a sponsor in a month: the payment day (capped at the
-- month's last day; start date's day, else the 1st, when not set), or that
-- month's first Amavasai / Pournami from the Star Calendar (moved dates
-- applied, hidden ones skipped). NULL when no lunar date is loaded.
CREATE OR REPLACE FUNCTION monthly_reminder_due_date(p_recurrence text, p_payment_day int, p_start date, p_month date)
RETURNS date LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN p_recurrence IN ('amavasai', 'pournami') THEN (
      SELECT min(coalesce(o.override_date, o.date)) FROM monthly_observances o
      WHERE o.event_key = p_recurrence AND NOT o.is_hidden
        AND coalesce(o.override_date, o.date) >= date_trunc('month', p_month)::date
        AND coalesce(o.override_date, o.date) < (date_trunc('month', p_month) + interval '1 month')::date)
    ELSE date_trunc('month', p_month)::date
      + (least(coalesce(p_payment_day, extract(day FROM p_start)::int, 1),
               extract(day FROM (date_trunc('month', p_month) + interval '1 month - 1 day'))::int) - 1)
  END
$$;

-- Creates the month's reminders (one per active monthly sponsor; never a
-- duplicate). Pending rows follow a changed payment day / recurrence. A
-- sponsor who already donated that month starts as "donated". Returns the
-- number of rows created.
CREATE OR REPLACE FUNCTION generate_monthly_reminders(p_month date DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  m0 date := date_trunc('month', p_month)::date;
  m1 date := (date_trunc('month', p_month) + interval '1 month')::date;
  created int;
BEGIN
  WITH due AS (
    SELECT s.id, s.reminder_recurrence AS basis,
           monthly_reminder_due_date(s.reminder_recurrence, s.payment_day, s.start_date, m0) AS due_date
    FROM monthly_sponsors s
    WHERE s.status = 'active' AND s.deleted_at IS NULL
      AND (s.start_date IS NULL OR s.start_date < m1)
  ), ins AS (
    INSERT INTO monthly_sponsor_reminders (monthly_sponsor_id, year, month, due_date, basis, status, donation_id, donated_at)
    SELECT d.id, extract(year FROM m0)::int, extract(month FROM m0)::int, d.due_date, d.basis,
           CASE WHEN dn.id IS NULL THEN 'pending' ELSE 'donated' END, dn.id, CASE WHEN dn.id IS NULL THEN NULL ELSE now() END
    FROM due d
    LEFT JOIN LATERAL (
      SELECT x.id FROM donations x
      WHERE x.monthly_sponsor_id = d.id AND x.donation_date >= m0 AND x.donation_date < m1
      ORDER BY x.donation_date LIMIT 1
    ) dn ON true
    WHERE d.due_date IS NOT NULL
    ON CONFLICT (monthly_sponsor_id, year, month) DO UPDATE
      SET due_date = EXCLUDED.due_date, basis = EXCLUDED.basis, updated_at = now()
      WHERE monthly_sponsor_reminders.status = 'pending'
        AND (monthly_sponsor_reminders.due_date, monthly_sponsor_reminders.basis) IS DISTINCT FROM (EXCLUDED.due_date, EXCLUDED.basis)
    RETURNING (xmax = 0) AS inserted
  )
  SELECT count(*) FILTER (WHERE inserted) INTO created FROM ins;
  RETURN created;
END;
$$;
GRANT EXECUTE ON FUNCTION generate_monthly_reminders(date) TO authenticated;
GRANT EXECUTE ON FUNCTION monthly_reminder_due_date(text, int, date, date) TO authenticated;

-- 5. Donation Received ---------------------------------------------------------
CREATE OR REPLACE FUNCTION mark_monthly_reminder_donated() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.monthly_sponsor_id IS NOT NULL AND NEW.donation_date IS NOT NULL THEN
    UPDATE monthly_sponsor_reminders
    SET status = 'donated', donation_id = NEW.id, donated_at = now(), updated_at = now()
    WHERE monthly_sponsor_id = NEW.monthly_sponsor_id
      AND year = extract(year FROM NEW.donation_date)::int
      AND month = extract(month FROM NEW.donation_date)::int
      AND status <> 'donated';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_mark_monthly_reminder_donated ON donations;
CREATE TRIGGER trg_mark_monthly_reminder_donated
  AFTER INSERT OR UPDATE OF monthly_sponsor_id, donation_date ON donations
  FOR EACH ROW EXECUTE FUNCTION mark_monthly_reminder_donated();

-- This month's and next month's reminders, now.
SELECT generate_monthly_reminders((now() AT TIME ZONE 'Asia/Kolkata')::date) AS created_this_month,
       generate_monthly_reminders(((now() AT TIME ZONE 'Asia/Kolkata') + interval '1 month')::date) AS created_next_month;

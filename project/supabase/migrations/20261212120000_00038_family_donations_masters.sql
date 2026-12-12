-- ============================================================
-- Donations for family members, with Relation and Donation Reason masters.
--
-- 1. relations: master list (English + Tamil, order, on/off). The family
--    tables' fixed relation lists are dropped so new relations can be used.
-- 2. donation_reasons: master list (English + Tamil, icon, colour, yearly
--    occasion, per-person, default lead days, default message, on/off).
-- 3. family_members / monthly_family_members: gender, active, deleted_at.
-- 4. donations: beneficiary_type (self / family_member / whole_family /
--    other_name), family_member_ids (one or many), other_beneficiary_name,
--    reason_id (→ donation_reasons). The reason note stays in reason_detail,
--    the linked occasion in occasion_id and the linked reminder in reminder_id.
--    Existing donations: beneficiary from what was saved (Self when nothing),
--    reason_id from the saved reason, else from the category, else
--    general_donation. The reason text itself is not changed.
-- 5. Occasions: remind on/off and "send to the member"; their reminders keep
--    the occasion's own lead days and the member's phone when chosen. Monthly
--    sponsors' family members' birthdays (date of birth) get yearly reminders.
-- 6. A received donation for a family member's occasion marks that year's
--    reminder "Donation Received".
--
-- Additive and safe to run again. Ends with before/after counts.
-- ============================================================

CREATE TEMP TABLE IF NOT EXISTS _counts_00038 AS
  SELECT (SELECT count(*) FROM donations) AS donations, (SELECT count(*) FROM family_members) AS family_members,
         (SELECT count(*) FROM monthly_family_members) AS monthly_family_members, (SELECT count(*) FROM special_occasions) AS occasions,
         (SELECT count(*) FROM due_reminders) AS due_reminders,
         (SELECT coalesce(md5(string_agg(id::text || coalesce(reason, '') || coalesce(in_name_of, '') || coalesce(amount::text, ''), ',' ORDER BY id)), '') FROM donations) AS donations_fingerprint;

-- 1. Relations --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS relations (
  key text PRIMARY KEY CHECK (key ~ '^[a-z_]+$'),
  name_en text NOT NULL,
  name_ta text NOT NULL,
  sort_order int NOT NULL DEFAULT 100,
  active boolean NOT NULL DEFAULT true,
  builtin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO relations (key, name_en, name_ta, sort_order, builtin) VALUES
  ('self', 'Self', 'தானே', 1, true), ('wife', 'Wife', 'மனைவி', 2, true), ('husband', 'Husband', 'கணவர்', 3, true),
  ('son', 'Son', 'மகன்', 4, true), ('daughter', 'Daughter', 'மகள்', 5, true), ('father', 'Father', 'தந்தை', 6, true),
  ('mother', 'Mother', 'தாய்', 7, true), ('grandfather', 'Grandfather', 'தாத்தா', 8, true), ('grandmother', 'Grandmother', 'பாட்டி', 9, true),
  ('grandson', 'Grandson', 'பேரன்', 10, true), ('granddaughter', 'Granddaughter', 'பேத்தி', 11, true), ('brother', 'Brother', 'சகோதரர்', 12, true),
  ('sister', 'Sister', 'சகோதரி', 13, true), ('father_in_law', 'Father-in-law', 'மாமனார்', 14, true), ('mother_in_law', 'Mother-in-law', 'மாமியார்', 15, true),
  ('son_in_law', 'Son-in-law', 'மருமகன்', 16, true), ('daughter_in_law', 'Daughter-in-law', 'மருமகள்', 17, true), ('uncle', 'Uncle', 'மாமா', 18, true),
  ('aunt', 'Aunt', 'அத்தை', 19, true), ('nephew', 'Nephew', 'மருமகன் (சகோதர மகன்)', 20, true), ('niece', 'Niece', 'மருமகள் (சகோதர மகள்)', 21, true),
  ('friend', 'Friend', 'நண்பர்', 22, true), ('other', 'Other', 'மற்றவை', 23, true),
  -- Values already used in the family tables.
  ('spouse', 'Spouse', 'வாழ்க்கைத் துணை', 24, true), ('grandchild', 'Grandchild', 'பேரக்குழந்தை', 25, true)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE relations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "relations_select" ON relations;
CREATE POLICY "relations_select" ON relations FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "relations_insert" ON relations;
CREATE POLICY "relations_insert" ON relations FOR INSERT TO authenticated WITH CHECK (current_app_role() = 'admin');
DROP POLICY IF EXISTS "relations_update" ON relations;
CREATE POLICY "relations_update" ON relations FOR UPDATE TO authenticated USING (current_app_role() = 'admin') WITH CHECK (current_app_role() = 'admin');

-- The fixed relation lists on the family tables go (the master decides what is offered).
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT con.conrelid::regclass AS tbl, con.conname
    FROM pg_constraint con
    WHERE con.contype = 'c' AND con.conrelid IN ('family_members'::regclass, 'monthly_family_members'::regclass)
      AND pg_get_constraintdef(con.oid) ILIKE '%relationship%' AND pg_get_constraintdef(con.oid) ILIKE '%daughter%'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tbl, c.conname);
  END LOOP;
END $$;

-- 2. Donation reasons -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS donation_reasons (
  key text PRIMARY KEY CHECK (key ~ '^[a-z_]+$'),
  name_en text NOT NULL,
  name_ta text NOT NULL,
  icon text NOT NULL DEFAULT '✨',
  colour text NOT NULL DEFAULT '#7c3aed',
  -- A yearly occasion (birthday, anniversary, memorial): suggested from saved occasions, and remindable.
  is_yearly boolean NOT NULL DEFAULT false,
  -- About one person: shown as "Daughter's Birthday".
  per_person boolean NOT NULL DEFAULT false,
  -- Which saved occasions it matches (occasion_types.category).
  occasion_category text CHECK (occasion_category IN ('birthday', 'anniversary', 'remembrance', 'other')),
  lead_days int CHECK (lead_days BETWEEN 0 AND 30),
  template_en text,
  template_ta text,
  -- "Other": a note is required.
  needs_note boolean NOT NULL DEFAULT false,
  sort_order int NOT NULL DEFAULT 100,
  active boolean NOT NULL DEFAULT true,
  builtin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO donation_reasons (key, name_en, name_ta, icon, colour, is_yearly, per_person, occasion_category, needs_note, sort_order, builtin) VALUES
  ('birthday', 'Birthday', 'பிறந்தநாள்', '🎂', '#ec4899', true, true, 'birthday', false, 1, true),
  ('first_birthday', 'First Birthday', 'முதல் பிறந்தநாள்', '🧁', '#f472b6', false, true, 'birthday', false, 2, true),
  ('wedding_anniversary', 'Wedding Anniversary', 'திருமண நாள்', '💍', '#e11d48', true, false, 'anniversary', false, 3, true),
  ('death_anniversary', 'Death Anniversary / Memorial', 'நினைவு நாள்', '🪔', '#64748b', true, true, 'remembrance', false, 4, true),
  ('thithi', 'Thithi / Thevasam', 'திதி / திவசம்', '🙏', '#475569', true, true, 'remembrance', false, 5, true),
  ('amavasai', 'Amavasai', 'அமாவாசை', '🌑', '#334155', false, false, NULL, false, 6, true),
  ('pournami', 'Pournami', 'பௌர்ணமி', '🌕', '#d97706', false, false, NULL, false, 7, true),
  ('monthly_sponsorship', 'Monthly Sponsorship', 'மாதாந்திர நன்கொடை', '🗓️', '#2563eb', false, false, NULL, false, 8, true),
  ('annadhanam', 'Annadhanam', 'அன்னதானம்', '🍛', '#16a34a', false, false, NULL, false, 9, true),
  ('naming_ceremony', 'Naming Ceremony', 'பெயர் சூட்டு விழா', '👶', '#0ea5e9', false, true, NULL, false, 10, true),
  ('ear_piercing', 'Ear Piercing', 'காது குத்து', '✨', '#a855f7', false, true, NULL, false, 11, true),
  ('house_warming', 'House Warming', 'கிரகப்பிரவேசம்', '🏠', '#ca8a04', false, false, NULL, false, 12, true),
  ('marriage', 'Marriage', 'திருமணம்', '💐', '#db2777', false, true, NULL, false, 13, true),
  ('success', 'Exam / Job Success', 'தேர்வு / வேலை வெற்றி', '🎓', '#0891b2', false, true, NULL, false, 14, true),
  ('thanksgiving', 'Recovery from Illness / Thanksgiving', 'நன்றிக் காணிக்கை', '🙏', '#059669', false, true, NULL, false, 15, true),
  ('vallalar_special_day', 'Vallalar special days (Thai Poosam, Vallalar Jayanthi)', 'வள்ளலார் சிறப்பு நாட்கள்', '🪷', '#f59e0b', false, false, NULL, false, 16, true),
  ('general_donation', 'General Donation', 'பொது நன்கொடை', '💝', '#7c3aed', false, false, NULL, false, 17, true),
  ('other', 'Other', 'மற்றவை', '✨', '#6b7280', false, false, NULL, true, 18, true)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE donation_reasons ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "donation_reasons_select" ON donation_reasons;
CREATE POLICY "donation_reasons_select" ON donation_reasons FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "donation_reasons_insert" ON donation_reasons;
CREATE POLICY "donation_reasons_insert" ON donation_reasons FOR INSERT TO authenticated WITH CHECK (current_app_role() = 'admin');
DROP POLICY IF EXISTS "donation_reasons_update" ON donation_reasons;
CREATE POLICY "donation_reasons_update" ON donation_reasons FOR UPDATE TO authenticated USING (current_app_role() = 'admin') WITH CHECK (current_app_role() = 'admin');

ALTER TABLE organization_settings ADD COLUMN IF NOT EXISTS suggestion_window_days int NOT NULL DEFAULT 15;

-- 3. Family members ------------------------------------------------------------------
ALTER TABLE family_members ADD COLUMN IF NOT EXISTS gender text;
ALTER TABLE family_members ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
ALTER TABLE family_members ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE monthly_family_members ADD COLUMN IF NOT EXISTS gender text;
ALTER TABLE monthly_family_members ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
ALTER TABLE monthly_family_members ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

-- 4. Donations ------------------------------------------------------------------------
ALTER TABLE donations ADD COLUMN IF NOT EXISTS beneficiary_type text NOT NULL DEFAULT 'self';
ALTER TABLE donations ADD COLUMN IF NOT EXISTS family_member_ids uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE donations ADD COLUMN IF NOT EXISTS other_beneficiary_name text;
ALTER TABLE donations ADD COLUMN IF NOT EXISTS reason_id text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'donations_beneficiary_type_check') THEN
    ALTER TABLE donations ADD CONSTRAINT donations_beneficiary_type_check CHECK (beneficiary_type IN ('self', 'family_member', 'whole_family', 'other_name'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'donations_reason_id_fkey') THEN
    ALTER TABLE donations ADD CONSTRAINT donations_reason_id_fkey FOREIGN KEY (reason_id) REFERENCES donation_reasons(key) ON UPDATE CASCADE;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_donations_family_member_ids ON donations USING gin (family_member_ids);
CREATE INDEX IF NOT EXISTS idx_donations_reason_id ON donations (reason_id);

-- Backfill (only rows not yet filled; the old columns are left as they are).
-- Triggers are off for the backfill only: no activity-log entry per old donation,
-- updated_at / totals / defaults untouched, and no reminder is marked by it.
ALTER TABLE donations DISABLE TRIGGER USER;
UPDATE donations SET beneficiary_type = 'family_member', family_member_ids = ARRAY[beneficiary_member_id]
WHERE beneficiary_member_id IS NOT NULL AND family_member_ids = '{}';
UPDATE donations SET beneficiary_type = 'other_name', other_beneficiary_name = btrim(in_name_of)
WHERE beneficiary_member_id IS NULL AND beneficiary_type = 'self'
  AND nullif(btrim(in_name_of), '') IS NOT NULL AND coalesce(beneficiary_relation, '') <> 'Self';

UPDATE donations d SET reason_id = CASE
    WHEN d.reason = 'Birthday' THEN 'birthday'
    WHEN d.reason = 'Wedding Anniversary' THEN 'wedding_anniversary'
    WHEN d.reason IN ('Memorial / Death Anniversary', 'Death Anniversary / Memorial') THEN 'death_anniversary'
    WHEN d.reason = 'Amavasai' THEN 'amavasai'
    WHEN d.reason = 'Pournami' THEN 'pournami'
    WHEN d.reason = 'Monthly Sponsorship' THEN 'monthly_sponsorship'
    WHEN d.reason = 'Thanksgiving' THEN 'thanksgiving'
    WHEN d.reason = 'General Donation' THEN 'general_donation'
    WHEN d.reason = 'Other' THEN 'other'
    WHEN d.sponsor_category IN ('Birthday', 'Star Birthday') THEN 'birthday'
    WHEN d.sponsor_category = 'Wedding Anniversary' THEN 'wedding_anniversary'
    WHEN d.sponsor_category = 'Memorial (Thithi)' THEN 'death_anniversary'
    WHEN d.sponsor_category = 'Monthly' OR d.monthly_sponsor_id IS NOT NULL THEN 'monthly_sponsorship'
    WHEN d.sponsor_category = 'Annadhanam' THEN 'annadhanam'
    WHEN nullif(btrim(d.reason), '') IS NOT NULL THEN 'other'
    ELSE 'general_donation' END
WHERE d.reason_id IS NULL;
ALTER TABLE donations ENABLE TRIGGER USER;

-- 5. Occasions: remind on/off, send to the member -------------------------------------------
ALTER TABLE special_occasions ADD COLUMN IF NOT EXISTS remind boolean NOT NULL DEFAULT true;
ALTER TABLE special_occasions ADD COLUMN IF NOT EXISTS send_to_member boolean NOT NULL DEFAULT false;
ALTER TABLE due_reminders ADD COLUMN IF NOT EXISTS lead_days int;
ALTER TABLE due_reminders ADD COLUMN IF NOT EXISTS recipient_phone text;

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
  JOIN sponsors sp ON sp.id = o.sponsor_id AND coalesce(sp.status, 'active') = 'active'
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

-- 6. Donation Received ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION mark_due_reminder_donated() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE on_day date := coalesce(NEW.occasion_date, NEW.donation_date);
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
    -- The occasion it was recorded against: this year's reminder.
    IF NEW.occasion_id IS NOT NULL AND on_day IS NOT NULL THEN
      UPDATE due_reminders SET status = 'donated', donation_id = NEW.id, donated_at = now(), updated_at = now()
      WHERE occasion_id = NEW.occasion_id AND status IN ('pending', 'sent') AND extract(year FROM due_date) = extract(year FROM on_day);
    END IF;
    -- A family member's occasion reminder within a month of the occasion date.
    IF coalesce(array_length(NEW.family_member_ids, 1), 0) > 0 AND on_day IS NOT NULL THEN
      UPDATE due_reminders SET status = 'donated', donation_id = NEW.id, donated_at = now(), updated_at = now()
      WHERE beneficiary_member_id = ANY (NEW.family_member_ids) AND status IN ('pending', 'sent')
        AND (occasion_id IS NOT NULL OR reason_key = 'birthday') AND due_date BETWEEN on_day - 30 AND on_day + 30;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_mark_due_reminder_donated ON donations;
CREATE TRIGGER trg_mark_due_reminder_donated
  AFTER INSERT OR UPDATE OF reminder_id, monthly_sponsor_id, donation_date, received, occasion_id, occasion_date, family_member_ids ON donations
  FOR EACH ROW EXECUTE FUNCTION mark_due_reminder_donated();

-- New reminders now (two weeks back to the end of next month, IST).
SELECT generate_due_reminders(
  ((now() AT TIME ZONE 'Asia/Kolkata')::date - 14),
  (date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata')) + interval '2 months - 1 day')::date
) AS reminders_created;

-- Before / after. "donations_unchanged" must be true: reason, name and amount of every old donation are as they were.
SELECT 'before' AS run, donations, family_members, monthly_family_members, occasions, due_reminders, NULL::boolean AS donations_unchanged FROM _counts_00038
UNION ALL
SELECT 'after', (SELECT count(*) FROM donations), (SELECT count(*) FROM family_members), (SELECT count(*) FROM monthly_family_members),
       (SELECT count(*) FROM special_occasions), (SELECT count(*) FROM due_reminders),
       (SELECT coalesce(md5(string_agg(id::text || coalesce(reason, '') || coalesce(in_name_of, '') || coalesce(amount::text, ''), ',' ORDER BY id)), '') FROM donations)
         = (SELECT donations_fingerprint FROM _counts_00038);

SELECT beneficiary_type, reason_id, count(*) AS donations FROM donations GROUP BY 1, 2 ORDER BY 1, 3 DESC;

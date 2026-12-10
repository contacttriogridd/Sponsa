-- ============================================================
-- Donations for a family member, with the reason, and a received status.
--
-- donations (all optional, additive):
--   beneficiary_member_id  uuid  family_members.id (regular sponsor) or
--                                monthly_family_members.id (monthly sponsor)
--   beneficiary_relation   text  "Daughter", "Self", … shown as "for Magizh (Daughter)"
--   received               bool  amount received (default true: every existing
--                                donation was recorded as received)
--   received_date          date  backfilled from donation_date
--   reminder_id            uuid  the reminder it was recorded from (linked in 00036)
-- Backfill: beneficiary and relation from the linked occasion.
--
-- Family relations: "Grandchild" allowed for both family tables (the old
-- values all stay valid).
--
-- Safe to run again. Ends with before/after counts.
-- ============================================================

CREATE TEMP TABLE IF NOT EXISTS _counts_00035 AS
  SELECT (SELECT count(*) FROM donations) AS donations, (SELECT count(*) FROM family_members) AS family_members,
         (SELECT count(*) FROM monthly_family_members) AS monthly_family_members;

ALTER TABLE donations ADD COLUMN IF NOT EXISTS beneficiary_member_id uuid;
ALTER TABLE donations ADD COLUMN IF NOT EXISTS beneficiary_relation text;
ALTER TABLE donations ADD COLUMN IF NOT EXISTS received boolean NOT NULL DEFAULT true;
ALTER TABLE donations ADD COLUMN IF NOT EXISTS received_date date;
ALTER TABLE donations ADD COLUMN IF NOT EXISTS reminder_id uuid;

UPDATE donations SET received_date = donation_date WHERE received AND received_date IS NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'donations' AND column_name = 'occasion_id') THEN
    UPDATE donations d
    SET beneficiary_member_id = coalesce(d.beneficiary_member_id, o.family_member_id),
        beneficiary_relation = coalesce(d.beneficiary_relation, nullif(btrim(o.relationship), ''))
    FROM special_occasions o
    WHERE d.occasion_id = o.id
      AND d.in_name_of IS NOT NULL
      AND (d.beneficiary_member_id IS NULL OR d.beneficiary_relation IS NULL);
  END IF;
END $$;

-- "Grandchild" as a family relation (constraint widened; nothing removed).
DO $$
DECLARE c text;
BEGIN
  SELECT conname INTO c FROM pg_constraint
  WHERE conrelid = 'family_members'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%relationship%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE family_members DROP CONSTRAINT %I', c); END IF;
  ALTER TABLE family_members ADD CONSTRAINT family_members_relationship_check CHECK (relationship IN (
    'Wife', 'Husband', 'Son', 'Daughter', 'Father', 'Mother', 'Brother', 'Sister', 'Grandchild', 'Other'));

  SELECT conname INTO c FROM pg_constraint
  WHERE conrelid = 'monthly_family_members'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%relationship%'
    AND pg_get_constraintdef(oid) NOT ILIKE '%relationship_other%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE monthly_family_members DROP CONSTRAINT %I', c); END IF;
  ALTER TABLE monthly_family_members ADD CONSTRAINT monthly_family_members_relationship_check CHECK (relationship IN (
    'Spouse', 'Son', 'Daughter', 'Father', 'Mother', 'Grandfather', 'Grandmother', 'Brother', 'Sister', 'Grandchild', 'Other'));
END $$;

SELECT 'before' AS run, * FROM _counts_00035
UNION ALL
SELECT 'after', (SELECT count(*) FROM donations), (SELECT count(*) FROM family_members), (SELECT count(*) FROM monthly_family_members);

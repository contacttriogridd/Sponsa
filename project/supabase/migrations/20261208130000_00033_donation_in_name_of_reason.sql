-- ============================================================
-- Donations: "In the name of" and "Reason / Occasion".
--
-- New optional columns on donations:
--   in_name_of     text  — who the donation is for (e.g. "Amma", "Late Sri Raman")
--   reason         text  — Birthday, Wedding Anniversary, Memorial / Death Anniversary,
--                          Amavasai, Pournami, Thanksgiving, General Donation, Other
--   reason_detail  text  — free text (what "Other" means, or extra detail)
--
-- Additive: nothing is removed. Old donations are backfilled where the answer
-- is already known:
--   • reason from the donation's category (Birthday / Star Birthday → Birthday,
--     Wedding Anniversary, Memorial (Thithi) → Memorial / Death Anniversary,
--     General / Annadhanam → General Donation), or from an occasion name that
--     says Amavasai / Pournami
--   • in_name_of from the linked occasion's person, when that person is not
--     the sponsor themself
-- Safe to run again (only empty fields are filled).
-- ============================================================

ALTER TABLE donations ADD COLUMN IF NOT EXISTS in_name_of text;
ALTER TABLE donations ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE donations ADD COLUMN IF NOT EXISTS reason_detail text;

UPDATE donations SET reason = CASE
    WHEN sponsor_category IN ('Birthday', 'Star Birthday') THEN 'Birthday'
    WHEN sponsor_category = 'Wedding Anniversary' THEN 'Wedding Anniversary'
    WHEN sponsor_category = 'Memorial (Thithi)' THEN 'Memorial / Death Anniversary'
    WHEN occasion_name ~* '(amavas|அமாவாசை)' THEN 'Amavasai'
    WHEN occasion_name ~* '(pournami|pournima|purnima|பௌர்ணமி)' THEN 'Pournami'
    WHEN sponsor_category IN ('General', 'Annadhanam') THEN 'General Donation'
  END
WHERE reason IS NULL
  AND (sponsor_category IN ('Birthday', 'Star Birthday', 'Wedding Anniversary', 'Memorial (Thithi)', 'General', 'Annadhanam')
       OR occasion_name ~* '(amavas|அமாவாசை|pournami|pournima|purnima|பௌர்ணமி)');

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'donations' AND column_name = 'occasion_id') THEN
    UPDATE donations d SET in_name_of = btrim(o.person_name)
    FROM special_occasions o
    LEFT JOIN sponsors s ON s.id = o.sponsor_id
    WHERE d.occasion_id = o.id
      AND d.in_name_of IS NULL
      AND coalesce(btrim(o.person_name), '') <> ''
      AND lower(btrim(o.person_name)) IS DISTINCT FROM lower(btrim(coalesce(s.full_name, '')));
  END IF;
END $$;

SELECT
  count(*) FILTER (WHERE reason IS NOT NULL) AS donations_with_reason,
  count(*) FILTER (WHERE in_name_of IS NOT NULL) AS donations_with_in_name_of,
  count(*) AS donations_total
FROM donations;

-- ============================================================
-- 00041 (26 Dec 2026): Monthly Sponsors page "needs migration 00011" after 00040.
--
-- Do NOT run 00011 again: it was applied long ago, and re-running it fails on
-- message_templates_type_check (it puts back the October list of template types).
--
-- Migration 00040 added two more links between sponsors and monthly_sponsors, so
-- the app now names the original link: monthly_sponsors.sponsor_id → sponsors,
-- constraint monthly_sponsors_sponsor_id_fkey. This makes sure that constraint
-- exists under exactly that name (renaming an older one if it has another name),
-- then reloads the API schema cache.
--
-- Changes no data. Safe to run more than once.
-- ============================================================

DO $$
DECLARE v_name text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'monthly_sponsors_sponsor_id_fkey'
                   AND conrelid = 'public.monthly_sponsors'::regclass) THEN
    -- An existing foreign key on monthly_sponsors(sponsor_id) under another name.
    SELECT c.conname INTO v_name
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.conrelid = 'public.monthly_sponsors'::regclass AND c.contype = 'f'
      AND c.confrelid = 'public.sponsors'::regclass AND a.attname = 'sponsor_id' AND array_length(c.conkey, 1) = 1
    LIMIT 1;
    IF v_name IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.monthly_sponsors RENAME CONSTRAINT %I TO monthly_sponsors_sponsor_id_fkey', v_name);
    ELSE
      ALTER TABLE public.monthly_sponsors ADD CONSTRAINT monthly_sponsors_sponsor_id_fkey
        FOREIGN KEY (sponsor_id) REFERENCES public.sponsors(id) ON DELETE SET NULL;
    END IF;
  END IF;
END $$;

-- The API (PostgREST) re-reads the tables and links.
NOTIFY pgrst, 'reload schema';

-- Check: one row per link between the two tables. The first must be monthly_sponsors_sponsor_id_fkey.
SELECT conname AS link, conrelid::regclass AS from_table, confrelid::regclass AS to_table
FROM pg_constraint
WHERE contype = 'f'
  AND ((conrelid = 'public.monthly_sponsors'::regclass AND confrelid = 'public.sponsors'::regclass)
    OR (conrelid = 'public.sponsors'::regclass AND confrelid = 'public.monthly_sponsors'::regclass))
ORDER BY conname;

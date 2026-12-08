-- ============================================================
-- International (UAE / Gulf) phone numbers.
--
-- Problem: a UAE number saved without "+" (e.g. "971 50 123 4567" or
-- "971501234567") was treated as invalid, so WhatsApp / SMS could not be
-- opened for it. normalize_phone() now matches the app (lib/phone.ts):
--
--   • "+91…", "0091…", "91" + 10 digits, or a bare 10-digit mobile → +91XXXXXXXXXX
--   • a known code kept as written: +971 / 971 / 00971, +966, +974, +968,
--     +965, +973 (without "+" only when the length fits that country)
--   • any other code written with "+" or "00" → kept, if 8–15 digits
--   • a country code is never replaced, and 91 is never put in front of a
--     number that already has one
--   • anything else is LEFT UNCHANGED and logged in phone_unparsed_numbers
--     (also listed on Settings → Numbers to fix)
--
-- Additive and safe to run again: the second run updates 0 rows. The last
-- statement lists the numbers that could not be parsed.
-- ============================================================

CREATE OR REPLACE FUNCTION normalize_phone(p text) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  raw text := btrim(regexp_replace(coalesce(p, ''), E'[\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2064\\uFEFF\\u00A0]', ' ', 'g'));
  d text;
  intl boolean;
  code text;
  loc text;
BEGIN
  IF raw = '' THEN RETURN NULL; END IF;
  d := regexp_replace(raw, '\D', '', 'g');
  intl := left(raw, 1) = '+';
  IF left(d, 2) = '00' THEN d := substr(d, 3); intl := true; END IF;
  IF d = '' THEN RETURN NULL; END IF;

  IF intl THEN
    IF left(d, 2) = '91' THEN
      loc := substr(d, 3);
      RETURN CASE WHEN length(loc) = 10 AND loc ~ '^[6-9]' THEN '+91' || loc ELSE NULL END;
    END IF;
    code := CASE WHEN left(d, 3) IN ('971', '966', '974', '968', '965', '973') THEN left(d, 3) END;
    IF code IS NOT NULL THEN
      loc := substr(d, 4);
      IF left(loc, 1) = '0' THEN loc := substr(loc, 2); END IF;  -- "+971 0 50…": trunk 0 is not dialled with the code
      RETURN CASE WHEN length(loc) BETWEEN 7 AND 15 THEN '+' || code || loc ELSE NULL END;
    END IF;
    RETURN CASE WHEN length(d) BETWEEN 8 AND 15 THEN '+' || d ELSE NULL END;
  END IF;

  -- No "+": an Indian mobile first…
  IF length(d) = 11 AND left(d, 1) = '0' THEN d := substr(d, 2); END IF;
  IF length(d) = 10 AND d ~ '^[6-9]' THEN RETURN '+91' || d; END IF;
  IF length(d) = 12 AND d ~ '^91[6-9]' THEN RETURN '+' || d; END IF;
  -- …else a number that already carries a known Gulf code.
  IF left(d, 3) = '971' AND length(d) IN (11, 12) THEN RETURN '+' || d; END IF;
  IF left(d, 3) = '966' AND length(d) = 12 THEN RETURN '+' || d; END IF;
  IF left(d, 3) IN ('974', '968', '965', '973') AND length(d) = 11 THEN RETURN '+' || d; END IF;
  RETURN NULL;
END;
$$;
GRANT EXECUTE ON FUNCTION normalize_phone(text) TO authenticated;

-- Numbers the migration could not parse (kept for the admin; never deleted automatically).
CREATE TABLE IF NOT EXISTS phone_unparsed_numbers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name text NOT NULL,
  column_name text NOT NULL,
  row_id text,
  value text,
  logged_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (table_name, column_name, row_id, value)
);
ALTER TABLE phone_unparsed_numbers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "phone_unparsed_numbers_select" ON phone_unparsed_numbers;
CREATE POLICY "phone_unparsed_numbers_select" ON phone_unparsed_numbers FOR SELECT TO authenticated
  USING (current_app_role() = 'admin');

DO $$
DECLARE
  c record;
  n_updated int;
  has_id boolean;
BEGIN
  FOR c IN
    SELECT * FROM (VALUES
      ('sponsors', 'phone'), ('sponsors', 'whatsapp'),
      ('family_members', 'phone'), ('family_members', 'whatsapp'),
      ('monthly_sponsors', 'phone'), ('monthly_family_members', 'phone'),
      ('special_occasions', 'contact_phone'),
      ('app_users', 'phone'),
      ('organization_settings', 'phone'), ('organization_settings', 'admin_whatsapp_number'), ('organization_settings', 'ack_whatsapp'),
      ('message_logs', 'sponsor_phone'), ('message_logs', 'recipient_phone'),
      ('whatsapp_messages', 'phone')
    ) AS v(t, col)
    WHERE EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = v.t AND column_name = v.col)
  LOOP
    EXECUTE format(
      'UPDATE %2$I SET %1$I = normalize_phone(%1$I)
       WHERE coalesce(btrim(%1$I), '''') <> '''' AND normalize_phone(%1$I) IS NOT NULL AND %1$I IS DISTINCT FROM normalize_phone(%1$I)', c.col, c.t);
    GET DIAGNOSTICS n_updated = ROW_COUNT;
    RAISE NOTICE '%.%: % number(s) normalised', c.t, c.col, n_updated;

    has_id := EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = c.t AND column_name = 'id');
    EXECUTE format(
      'INSERT INTO phone_unparsed_numbers (table_name, column_name, row_id, value)
       SELECT %3$L, %4$L, %5$s, %1$I FROM %2$I
       WHERE coalesce(btrim(%1$I), '''') <> '''' AND normalize_phone(%1$I) IS NULL
       ON CONFLICT DO NOTHING',
      c.col, c.t, c.t, c.col, CASE WHEN has_id THEN 'id::text' ELSE 'NULL' END);
  END LOOP;

  -- Drop log entries that have since been fixed.
  DELETE FROM phone_unparsed_numbers l WHERE normalize_phone(l.value) IS NOT NULL;
END $$;

-- Numbers that still need a manual fix (Settings → Numbers to fix).
SELECT table_name, column_name, row_id, value, logged_at
FROM phone_unparsed_numbers
ORDER BY table_name, column_name, value;

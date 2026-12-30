-- ============================================================
-- 00042 (30 Dec 2026): Festival Wishes for every festival, in Tamil and English,
-- for Sponsors and Monthly Sponsors.
--
-- Extends the Festival Wishes tables from migration 00019 (no second version):
--   festivals            + emoji, wish_en, wish_ta (the {{festival_wish}} line),
--                          fixed_date ('MM-DD' for festivals on the same day every
--                          year: New Year, Republic Day, Independence Day, Christmas)
--   festival_dates       NEW: one date per festival per year (most dates change
--                          every year, so they are never calculated or guessed)
--   festival_opt_outs    NEW: "Do not send" for one sponsor and one festival
--   festival_templates   four per festival (Sponsors / Monthly × English / Tamil),
--                          from the standard layouts with {{festival_wish}}
--
-- Safe to run more than once: nothing is duplicated and nothing staff edited is
-- overwritten. Deepavali keeps its existing (possibly edited) templates; a festival
-- that already exists keeps its names, order, on/off and wishes.
-- No sponsor, message log or birthday / star day / event / donation message changes.
-- ============================================================

-- 1. Festival columns ------------------------------------------------------------------
ALTER TABLE festivals ADD COLUMN IF NOT EXISTS emoji text;
ALTER TABLE festivals ADD COLUMN IF NOT EXISTS wish_en text;
ALTER TABLE festivals ADD COLUMN IF NOT EXISTS wish_ta text;
ALTER TABLE festivals ADD COLUMN IF NOT EXISTS fixed_date text CHECK (fixed_date IS NULL OR fixed_date ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$');
ALTER TABLE festivals ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

-- 2. Dates per year -----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS festival_dates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals(id) ON DELETE CASCADE,
  year int NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  date date NOT NULL,
  -- Staff confirmed this date (seeded dates were given by the trust).
  confirmed boolean NOT NULL DEFAULT true,
  updated_at timestamptz DEFAULT now(),
  UNIQUE (festival_id, year)
);
CREATE INDEX IF NOT EXISTS idx_festival_dates_date ON festival_dates (date);

-- 3. "Do not send" for one sponsor and one festival ----------------------------------------
CREATE TABLE IF NOT EXISTS festival_opt_outs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals(id) ON DELETE CASCADE,
  sponsor_id uuid REFERENCES sponsors(id) ON DELETE CASCADE,
  monthly_sponsor_id uuid REFERENCES monthly_sponsors(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now(),
  CHECK ((sponsor_id IS NULL) <> (monthly_sponsor_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_festival_opt_outs_sponsor ON festival_opt_outs (festival_id, sponsor_id) WHERE sponsor_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_festival_opt_outs_monthly ON festival_opt_outs (festival_id, monthly_sponsor_id) WHERE monthly_sponsor_id IS NOT NULL;

-- Same access as festivals (00019): everyone signed in reads; Admin and Staff change.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['festival_dates', 'festival_opt_outs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "%s_select" ON %I', t, t);
    EXECUTE format('CREATE POLICY "%s_select" ON %I FOR SELECT TO authenticated USING (true)', t, t);
    EXECUTE format('DROP POLICY IF EXISTS "%s_insert" ON %I', t, t);
    EXECUTE format('CREATE POLICY "%s_insert" ON %I FOR INSERT TO authenticated WITH CHECK (current_app_role() IN (''admin'', ''collector''))', t, t);
    EXECUTE format('DROP POLICY IF EXISTS "%s_update" ON %I', t, t);
    EXECUTE format('CREATE POLICY "%s_update" ON %I FOR UPDATE TO authenticated USING (current_app_role() IN (''admin'', ''collector'')) WITH CHECK (current_app_role() IN (''admin'', ''collector''))', t, t);
    EXECUTE format('DROP POLICY IF EXISTS "%s_delete" ON %I', t, t);
    EXECUTE format('CREATE POLICY "%s_delete" ON %I FOR DELETE TO authenticated USING (current_app_role() IN (''admin'', ''collector''))', t, t);
  END LOOP;
END $$;

-- 4. Festivals (key, names, emoji, wishes, fixed day, order) ------------------------------
-- An existing festival keeps everything staff set; only empty emoji / wish / fixed day are filled.
INSERT INTO festivals (key, name_en, name_ta, emoji, wish_en, wish_ta, fixed_date, sort_order) VALUES
('new_year', 'New Year', 'ஆங்கிலப் புத்தாண்டு', '🎉',
 'Happy New Year {{year}}! May this year bring you good health, peace and happiness.',
 'இனிய {{year}} புத்தாண்டு நல்வாழ்த்துகள்! இந்த ஆண்டு உங்களுக்கு நல்ல உடல்நலமும் அமைதியும் மகிழ்ச்சியும் தரட்டும்.', '01-01', 1),
('bhogi', 'Bhogi', 'போகி', '🔥',
 'Happy Bhogi! May old worries leave and new hope fill your home.',
 'இனிய போகி நல்வாழ்த்துகள்! பழைய கவலைகள் நீங்கி, புதிய நம்பிக்கை மலரட்டும்.', NULL, 2),
('thai_pongal', 'Thai Pongal', 'தைப்பொங்கல்', '🌾',
 'Happy Pongal! May joy and prosperity overflow in your home.',
 'இனிய பொங்கல் நல்வாழ்த்துகள்! உங்கள் இல்லத்தில் மகிழ்ச்சியும் வளமும் பொங்கட்டும்.', NULL, 3),
('mattu_pongal', 'Mattu Pongal / Thiruvalluvar Day', 'மாட்டுப் பொங்கல் / திருவள்ளுவர் தினம்', '🐂',
 'Happy Mattu Pongal and Thiruvalluvar Day! May kindness to all living beings guide us.',
 'இனிய மாட்டுப் பொங்கல் மற்றும் திருவள்ளுவர் தின வாழ்த்துகள்! எல்லா உயிர்களிடமும் அன்பு பெருகட்டும்.', NULL, 4),
('kaanum_pongal', 'Kaanum Pongal / Uzhavar Thirunal', 'காணும் பொங்கல் / உழவர் திருநாள்', '🌾',
 'Happy Kaanum Pongal! May your family bonds grow stronger. Our thanks to the farmers who feed us all.',
 'இனிய காணும் பொங்கல் மற்றும் உழவர் திருநாள் வாழ்த்துகள்! உறவுகள் வலுப்பெறட்டும். உணவளிக்கும் உழவர்களுக்கு நன்றி.', NULL, 5),
('thai_poosam', 'Thai Poosam', 'தைப்பூசம்', '🪔',
 'Thai Poosam greetings! May the light of Vallalar''s compassion shine in every heart.',
 'இனிய தைப்பூச நல்வாழ்த்துகள்! வள்ளலாரின் கருணை ஒளி அனைவர் உள்ளத்திலும் பரவட்டும். அருட்பெருஞ்ஜோதி தனிப்பெருங்கருணை!', NULL, 6),
('republic_day', 'Republic Day', 'குடியரசு தினம்', '🇮🇳',
 'Happy Republic Day! May unity and service to others guide our nation.',
 'இனிய குடியரசு தின வாழ்த்துகள்! ஒற்றுமையும் சேவை மனப்பான்மையும் வளரட்டும்.', '01-26', 7),
('maha_shivaratri', 'Maha Shivaratri', 'மகா சிவராத்திரி', '🕉️',
 'Maha Shivaratri greetings! May Lord Shiva bless your family with peace and strength.',
 'மகா சிவராத்திரி நல்வாழ்த்துகள்! சிவபெருமான் அருளால் அமைதியும் வலிமையும் பெருகட்டும்.', NULL, 8),
('ramzan', 'Ramzan', 'ரம்ஜான்', '🌙',
 'Eid Mubarak! May this day bring peace, happiness and blessings to your family.',
 'இனிய ரம்ஜான் நல்வாழ்த்துகள்! அமைதியும் மகிழ்ச்சியும் உங்கள் இல்லத்தில் நிறையட்டும்.', NULL, 9),
('panguni_uthiram', 'Panguni Uthiram', 'பங்குனி உத்திரம்', '🪔',
 'Panguni Uthiram greetings! May divine grace bring harmony to your home.',
 'இனிய பங்குனி உத்திர நல்வாழ்த்துகள்! இறையருளால் இல்லத்தில் ஒற்றுமையும் மகிழ்ச்சியும் பெருகட்டும்.', NULL, 10),
('good_friday', 'Good Friday', 'புனித வெள்ளி', '🙏',
 'On this Good Friday, we remember the message of love and sacrifice. May peace be with your family.',
 'இந்தப் புனித வெள்ளியில் அன்பையும் தியாகத்தையும் நினைவுகூர்வோம். உங்கள் குடும்பத்தில் அமைதி நிலவட்டும்.', NULL, 11),
('ugadi', 'Telugu New Year (Ugadi)', 'யுகாதி', '🌿',
 'Happy Ugadi! May the new year bring health, success and happiness.',
 'இனிய யுகாதி நல்வாழ்த்துகள்! புத்தாண்டு நலமும் வெற்றியும் மகிழ்ச்சியும் தரட்டும்.', NULL, 12),
('tamil_new_year', 'Tamil New Year', 'தமிழ்ப் புத்தாண்டு', '🌼',
 'Happy Tamil New Year! May the year ahead be filled with health and prosperity.',
 'இனிய தமிழ்ப் புத்தாண்டு நல்வாழ்த்துகள்! இந்த ஆண்டு நலமும் வளமும் நிறைந்ததாக அமையட்டும்.', NULL, 13),
('bakrid', 'Bakrid', 'பக்ரீத்', '🌙',
 'Eid al-Adha Mubarak! May the spirit of giving bring peace to your home.',
 'இனிய பக்ரீத் நல்வாழ்த்துகள்! ஈகையும் அன்பும் பெருகி, அமைதி நிலவட்டும்.', NULL, 14),
('aadi_perukku', 'Aadi Perukku', 'ஆடிப்பெருக்கு', '🌊',
 'Happy Aadi Perukku! May your life flourish like the flowing river.',
 'இனிய ஆடிப்பெருக்கு நல்வாழ்த்துகள்! பெருகி வரும் ஆற்றைப் போல வாழ்வில் வளம் பெருகட்டும்.', NULL, 15),
('independence_day', 'Independence Day', 'சுதந்திர தினம்', '🇮🇳',
 'Happy Independence Day! Let us honour our freedom by caring for one another.',
 'இனிய சுதந்திர தின வாழ்த்துகள்! ஒருவருக்கொருவர் துணை நின்று சுதந்திரத்தைப் போற்றுவோம்.', '08-15', 16),
('krishna_jayanthi', 'Krishna Jayanthi', 'கிருஷ்ண ஜெயந்தி', '🪈',
 'Happy Krishna Jayanthi! May Lord Krishna fill your home with love and joy.',
 'இனிய கிருஷ்ண ஜெயந்தி நல்வாழ்த்துகள்! கண்ணன் அருளால் அன்பும் ஆனந்தமும் நிறையட்டும்.', NULL, 17),
('vinayagar_chaturthi', 'Vinayagar Chaturthi', 'விநாயகர் சதுர்த்தி', '🐘',
 'Happy Vinayagar Chaturthi! May Lord Vinayagar remove every obstacle from your path.',
 'இனிய விநாயகர் சதுர்த்தி நல்வாழ்த்துகள்! விநாயகர் அருளால் தடைகள் நீங்கி வெற்றிகள் சேரட்டும்.', NULL, 18),
('ayudha_pooja', 'Ayudha Pooja / Saraswathi Pooja', 'ஆயுத பூஜை / சரஸ்வதி பூஜை', '📚',
 'Happy Ayudha Pooja and Saraswathi Pooja! May your work and learning be blessed.',
 'இனிய ஆயுத பூஜை மற்றும் சரஸ்வதி பூஜை நல்வாழ்த்துகள்! தொழிலும் கல்வியும் சிறக்கட்டும்.', NULL, 19),
('vijayadashami', 'Vijayadashami', 'விஜயதசமி', '🌺',
 'Happy Vijayadashami! May every new beginning lead to success.',
 'இனிய விஜயதசமி நல்வாழ்த்துகள்! புதிய தொடக்கங்கள் அனைத்தும் வெற்றி பெறட்டும்.', NULL, 20),
('deepavali', 'Deepavali', 'தீபாவளி', '🪔',
 'Happy Deepavali! May the festival of lights bring joy and good health to your home.',
 'இனிய தீபாவளி நல்வாழ்த்துகள்! தீப ஒளி உங்கள் இல்லத்தில் மகிழ்ச்சியும் நலமும் நிறைக்கட்டும்.', NULL, 21),
('karthigai_deepam', 'Karthigai Deepam', 'கார்த்திகை தீபம்', '🪔',
 'Karthigai Deepam greetings! May its light bring peace and wisdom to your home.',
 'இனிய கார்த்திகை தீப நல்வாழ்த்துகள்! தீப ஒளி இல்லத்தில் அமைதியும் ஞானமும் பரப்பட்டும்.', NULL, 22),
('vaikunta_ekadasi', 'Vaikunta Ekadasi', 'வைகுண்ட ஏகாதசி', '🙏',
 'Vaikunta Ekadasi greetings! May Lord Perumal bless your family with peace and well-being.',
 'வைகுண்ட ஏகாதசி நல்வாழ்த்துகள்! பெருமாள் அருளால் அமைதியும் நலமும் பெருகட்டும்.', NULL, 23),
('christmas', 'Christmas', 'கிறிஸ்துமஸ்', '🎄',
 'Merry Christmas! May love, peace and joy fill your home.',
 'இனிய கிறிஸ்துமஸ் நல்வாழ்த்துகள்! அன்பும் அமைதியும் மகிழ்ச்சியும் நிறையட்டும்.', '12-25', 24)
ON CONFLICT (key) DO UPDATE SET
  emoji = coalesce(festivals.emoji, EXCLUDED.emoji),
  wish_en = coalesce(festivals.wish_en, EXCLUDED.wish_en),
  wish_ta = coalesce(festivals.wish_ta, EXCLUDED.wish_ta),
  fixed_date = coalesce(festivals.fixed_date, EXCLUDED.fixed_date);

-- 5. Four templates per festival from the standard layouts --------------------------------
-- ON CONFLICT DO NOTHING: an existing template (Deepavali's, or any staff edit) is kept as it is.
INSERT INTO festival_templates (festival_id, category, language, body, default_body)
SELECT f.id, l.category, l.language, l.body, l.body
FROM festivals f
CROSS JOIN (VALUES
('general', 'en',
'Dear {{sponsor_name}},

{{festival_wish}}

Your kind support helps us serve food to those in hunger. Thank you.

With gratitude,
{{organization_name}}'),
('general', 'ta',
'அன்புள்ள {{sponsor_name}} அவர்களுக்கு,

{{festival_wish}}

பசித்தோருக்கு உணவளிக்கும் எங்கள் பணிக்கு நீங்கள் அளிக்கும் ஆதரவுக்கு மனமார்ந்த நன்றி.

நன்றியுடன்,
{{organization_name}}'),
('monthly', 'en',
'Dear {{sponsor_name}} and family,

{{festival_wish}}

Our special wishes to {{family_member_names}}.

Your monthly support keeps our annadhanam going. Thank you for your trust and generosity.

With gratitude,
{{organization_name}}'),
('monthly', 'ta',
'அன்புள்ள {{sponsor_name}} அவர்களுக்கும் குடும்பத்தினருக்கும்,

{{festival_wish}}

{{family_member_names}} உட்பட குடும்பத்தினர் அனைவருக்கும் எங்கள் சிறப்பு வாழ்த்துகள்.

மாதந்தோறும் நீங்கள் அளிக்கும் ஆதரவால் எங்கள் அன்னதானப் பணி தொடர்கிறது. உங்கள் அன்புக்கு நெஞ்சார்ந்த நன்றி.

நன்றியுடன்,
{{organization_name}}')
) AS l(category, language, body)
WHERE f.key IN ('new_year', 'bhogi', 'thai_pongal', 'mattu_pongal', 'kaanum_pongal', 'thai_poosam', 'republic_day',
                'maha_shivaratri', 'ramzan', 'panguni_uthiram', 'good_friday', 'ugadi', 'tamil_new_year', 'bakrid',
                'aadi_perukku', 'independence_day', 'krishna_jayanthi', 'vinayagar_chaturthi', 'ayudha_pooja',
                'vijayadashami', 'deepavali', 'karthigai_deepam', 'vaikunta_ekadasi', 'christmas')
ON CONFLICT (festival_id, category, language) DO NOTHING;

-- 6. 2027 dates (as given by the trust). Krishna Jayanthi, Vijayadashami and Vaikunta Ekadasi
--    have no date yet: staff set them in Settings → Festivals. An existing date is never changed.
INSERT INTO festival_dates (festival_id, year, date, confirmed)
SELECT f.id, 2027, v.d::date, true
FROM (VALUES
  ('new_year', '2027-01-01'), ('bhogi', '2027-01-14'), ('thai_pongal', '2027-01-15'), ('mattu_pongal', '2027-01-16'),
  ('kaanum_pongal', '2027-01-17'), ('thai_poosam', '2027-01-22'), ('republic_day', '2027-01-26'),
  ('maha_shivaratri', '2027-03-06'), ('ramzan', '2027-03-10'), ('panguni_uthiram', '2027-03-22'), ('good_friday', '2027-03-26'),
  ('ugadi', '2027-04-07'), ('tamil_new_year', '2027-04-14'), ('bakrid', '2027-05-17'), ('aadi_perukku', '2027-08-03'),
  ('independence_day', '2027-08-15'), ('vinayagar_chaturthi', '2027-09-04'), ('ayudha_pooja', '2027-10-08'),
  ('deepavali', '2027-10-28'), ('karthigai_deepam', '2027-12-11'), ('christmas', '2027-12-25')
) AS v(k, d)
JOIN festivals f ON f.key = v.k
ON CONFLICT (festival_id, year) DO NOTHING;

-- Check: 24+ festivals, 4 templates each, 21 dates for 2027.
SELECT f.emoji, f.name_en, f.is_active,
       (SELECT count(*) FROM festival_templates t WHERE t.festival_id = f.id) AS templates,
       (SELECT d.date FROM festival_dates d WHERE d.festival_id = f.id AND d.year = 2027) AS date_2027
FROM festivals f ORDER BY f.sort_order, f.name_en;

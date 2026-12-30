import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_FESTIVAL_LAYOUTS, buildFestivalMessage, festivalDateIn, festivalKeyFrom, festivalsDueSoon,
  fillFestivalTemplate, nextOccurrence, sortOccurrences, unfilledPlaceholders,
  type Festival, type FestivalDate,
} from '@/lib/festival';
import { DEFAULT_ORGANIZATION_NAMES as ORG } from '@/lib/organization';
import { DASHBOARD_SECTIONS, dashboardRows } from '@/lib/dashboard-sections';
import { BACKUP_TABLES } from '@/lib/backup';

const src = (p: string) => readFileSync(p, 'utf8');
const MIGRATION = src('supabase/migrations/20261230120000_00042_festival_wishes_all_festivals.sql');

const fest = (key: string, extra: Partial<Festival> = {}): Festival => ({
  id: `id-${key}`, key, name_en: key, name_ta: key, is_active: true, sort_order: 1, ...extra,
});
const NEW_YEAR = fest('new_year', {
  fixed_date: '01-01', emoji: '🎉',
  wish_en: 'Happy New Year {{year}}! May this year bring you good health, peace and happiness.',
  wish_ta: 'இனிய {{year}} புத்தாண்டு நல்வாழ்த்துகள்! இந்த ஆண்டு உங்களுக்கு நல்ல உடல்நலமும் அமைதியும் மகிழ்ச்சியும் தரட்டும்.',
});
const PONGAL = fest('thai_pongal', {
  sort_order: 3,
  wish_en: 'Happy Pongal! May joy and prosperity overflow in your home.',
  wish_ta: 'இனிய பொங்கல் நல்வாழ்த்துகள்! உங்கள் இல்லத்தில் மகிழ்ச்சியும் வளமும் பொங்கட்டும்.',
});
const wishes = (f: Festival) => ({ en: f.wish_en || '', ta: f.wish_ta || '' });

// Test 1–2: New Year and Thai Pongal, both lists, every language.
for (const f of [NEW_YEAR, PONGAL]) {
  for (const category of ['general', 'monthly'] as const) {
    for (const language of ['en', 'ta', 'both'] as const) {
      test(`${f.key} · ${category} · ${language}: fully filled`, () => {
        const text = buildFestivalMessage(language, DEFAULT_FESTIVAL_LAYOUTS[category], {
          sponsor_name: 'Ravi', family_member_names: 'Priya and Arun', wishes: wishes(f), year: 2027,
        }, ORG);
        assert.deepEqual(unfilledPlaceholders(text), []);
        assert.match(text, /Ravi/);
        if (language !== 'ta') assert.ok(text.includes(f.wish_en!.replace('{{year}}', '2027')));
        if (language !== 'en') assert.ok(text.includes(f.wish_ta!.replace('{{year}}', '2027')));
        if (language !== 'ta') assert.match(text, /VP TRUST/);
        if (language !== 'en') assert.ok(text.includes(ORG.org_name_ta));
      });
    }
  }
}

test('{{year}} inside the wish and in the template uses the festival year', () => {
  const text = fillFestivalTemplate('{{festival_wish}} ({{year}})', 'en', { sponsor_name: 'Ravi', wishes: wishes(NEW_YEAR), year: 2027 }, ORG);
  assert.equal(text, 'Happy New Year 2027! May this year bring you good health, peace and happiness. (2027)');
});

test('monthly with no family members: the family line is removed', () => {
  for (const language of ['en', 'ta'] as const) {
    const text = fillFestivalTemplate(DEFAULT_FESTIVAL_LAYOUTS.monthly[language], language, { sponsor_name: 'Ravi', family_member_names: '', wishes: wishes(PONGAL), year: 2027 }, ORG);
    assert.deepEqual(unfilledPlaceholders(text), []);
    assert.ok(!/special wishes to|சிறப்பு வாழ்த்துகள்/.test(text), text);
    assert.ok(!/\n\n\n/.test(text));
  }
});

test('monthly with family members: their names are in the message', () => {
  const text = fillFestivalTemplate(DEFAULT_FESTIVAL_LAYOUTS.monthly.en, 'en', { sponsor_name: 'Ravi', family_member_names: 'Priya and Arun', wishes: wishes(PONGAL), year: 2027 }, ORG);
  assert.match(text, /Our special wishes to Priya and Arun\./);
});

test('a missing wish or unknown placeholder stays visible, so the message is not sent', () => {
  const noWish = fillFestivalTemplate(DEFAULT_FESTIVAL_LAYOUTS.general.en, 'en', { sponsor_name: 'Ravi', year: 2027 }, ORG);
  assert.deepEqual(unfilledPlaceholders(noWish), ['festival_wish']);
  assert.deepEqual(unfilledPlaceholders('Hi {{ sponsor_name }} {{foo}} {{foo}}'), ['sponsor_name', 'foo']);
});

test('Deepavali-style template (no {{festival_wish}}) still fills as before', () => {
  const t = 'Dear {{sponsor_name}},\nHeartfelt Deepavali greetings from {{organization_name}}! 🪔';
  assert.equal(fillFestivalTemplate(t, 'en', { sponsor_name: 'Ravi' }, ORG), 'Dear Ravi,\nHeartfelt Deepavali greetings from VP TRUST! 🪔');
});

// Dates.
test('on 30 Dec 2026, New Year is 1 Jan 2027 (fixed date), wishes for 2027', () => {
  const o = nextOccurrence(NEW_YEAR, [], '2026-12-30');
  assert.deepEqual([o.year, o.date, o.daysLeft, o.status], [2027, '2027-01-01', 2, 'dated']);
});

test('fixed dates are prefilled for a new year; others are never guessed', () => {
  assert.equal(festivalDateIn(NEW_YEAR, 2031, [])?.date, '2031-01-01');
  assert.equal(festivalDateIn(PONGAL, 2031, []), null);
});

test('stored date is used; no date → Set date; had a date last year → Confirm date', () => {
  const d: FestivalDate[] = [{ festival_id: PONGAL.id, year: 2027, date: '2027-01-15', confirmed: true }];
  assert.deepEqual(nextOccurrence(PONGAL, d, '2026-12-30').date, '2027-01-15');
  const krishna = fest('krishna_jayanthi');
  const set = nextOccurrence(krishna, d, '2026-12-30');
  assert.equal(set.status, 'set_date');
  assert.equal(set.year, 2027); // next year's dates are being entered
  const later = nextOccurrence(PONGAL, d, '2027-02-01'); // 2027's has passed, 2028 not set
  assert.deepEqual([later.year, later.date, later.status], [2028, null, 'confirm_date']);
});

test('Sent ✓ is per year: next year is a new occurrence year', () => {
  const d: FestivalDate[] = [{ festival_id: PONGAL.id, year: 2027, date: '2027-01-15', confirmed: true }, { festival_id: PONGAL.id, year: 2028, date: '2028-01-15', confirmed: true }];
  assert.equal(nextOccurrence(PONGAL, d, '2027-01-10').year, 2027);
  assert.equal(nextOccurrence(PONGAL, d, '2027-01-16').year, 2028);
  assert.match(src('app/festival-wishes/page.tsx'), /festival_year === y/);
});

test('cards: dated first by date, then the rest by order; dashboard shows 0–3 days ahead', () => {
  const d: FestivalDate[] = [{ festival_id: PONGAL.id, year: 2027, date: '2027-01-15', confirmed: true }];
  const occ = [fest('vaikunta_ekadasi', { sort_order: 23 }), PONGAL, NEW_YEAR, fest('bhogi', { sort_order: 2 })].map((f) => nextOccurrence(f, d, '2026-12-30'));
  assert.deepEqual(sortOccurrences(occ).map((o) => o.festival.key), ['new_year', 'thai_pongal', 'bhogi', 'vaikunta_ekadasi']);
  assert.deepEqual(festivalsDueSoon(occ).map((o) => o.festival.key), ['new_year']);
  assert.deepEqual(festivalsDueSoon([nextOccurrence({ ...NEW_YEAR, is_active: false }, [], '2026-12-30')]), []);
});

test('new festival key from its name', () => {
  assert.equal(festivalKeyFrom('Onam Festival'), 'onam_festival');
  assert.equal(festivalKeyFrom('  '), 'festival');
});

// Migration safety.
test('migration 00042 is additive and re-runnable without overwriting edits', () => {
  assert.ok(!/\bDROP\s+(TABLE|COLUMN)|TRUNCATE|DELETE\s+FROM/i.test(MIGRATION));
  assert.match(MIGRATION, /ON CONFLICT \(festival_id, category, language\) DO NOTHING/);
  assert.match(MIGRATION, /ON CONFLICT \(festival_id, year\) DO NOTHING/);
  assert.match(MIGRATION, /wish_en = coalesce\(festivals\.wish_en, EXCLUDED\.wish_en\)/);
  assert.ok(!/ON CONFLICT \(key\) DO UPDATE SET[^;]*name_en/.test(MIGRATION), 'names are never overwritten');
  for (const key of ['new_year', 'bhogi', 'thai_pongal', 'mattu_pongal', 'kaanum_pongal', 'krishna_jayanthi', 'vijayadashami', 'vaikunta_ekadasi', 'christmas']) {
    assert.ok(MIGRATION.includes(`'${key}'`), key);
  }
  for (const key of ['krishna_jayanthi', 'vijayadashami', 'vaikunta_ekadasi']) {
    assert.ok(!new RegExp(`\\('${key}', '20\\d\\d`).test(MIGRATION), `${key} has no seeded date`);
  }
});

test('the SQL layouts match DEFAULT_FESTIVAL_LAYOUTS', () => {
  const sql = (s: string) => s.replace(/'/g, "''");
  for (const c of ['general', 'monthly'] as const) for (const l of ['en', 'ta'] as const) {
    for (const line of DEFAULT_FESTIVAL_LAYOUTS[c][l].split('\n').filter(Boolean)) assert.ok(MIGRATION.includes(sql(line)), line);
  }
});

// Screens and sending rules.
test('sending: opt-outs, duplicate numbers, unfilled placeholders, Next button', () => {
  const page = src('app/festival-wishes/page.tsx');
  assert.match(page, /festival_opt_outs/);
  assert.match(page, /Same number as/);
  assert.match(page, /unfilledPlaceholders\(text\)/);
  assert.match(page, /Next →/);
  assert.match(page, /status: 'opened'/); // Sent ✓ only after staff confirm
  assert.match(page, /\.is\('deleted_at', null\)/);
});

test('dashboard, settings and backup include festivals', () => {
  assert.ok(DASHBOARD_SECTIONS.find((s) => s.id === 'festival-due')?.visible);
  assert.ok(dashboardRows().flat().includes('festival-due'));
  assert.match(src('app/dashboard/page.tsx'), /'festival-due': \(\) => <FestivalDueCard \/>/);
  assert.match(src('app/settings/page.tsx'), /\/settings\/festivals/);
  assert.ok((BACKUP_TABLES as readonly string[]).includes('festival_dates'));
  assert.ok((BACKUP_TABLES as readonly string[]).includes('festival_opt_outs'));
});

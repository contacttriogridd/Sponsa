import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DASHBOARD_SECTIONS, dashboardRows } from '@/lib/dashboard-sections';
import { sponsorMonthRows, type DueDonation, type DueSponsor } from '@/lib/monthly-dues';
import { donorsWhoGave, notGivenForMonth, occasionDatesInMonth, type NotGivenOccasion, type NotGivenSponsor } from '@/lib/not-given';
import { STAR_DAY_KEY, isOptedIn, monthOverride, optedIn, standingOptIn, type OptInPlan } from '@/lib/opt-ins';
import { sponsorsForDay } from '@/lib/day-sponsors';
import { DEFAULT_OCCASION_TYPES, draftToRow, newDraft, validateDraft } from '@/lib/occasion-draft';
import { DATE_NOT_SET, occasionDateLine } from '@/lib/occasion-text';
import { getNextOccurrence, nextOccurrenceOf } from '@/lib/date-utils';
import { REPORT_COLUMNS, buildMonthlyReport, inReportMonth, monthlyReportCsvRows, type ReportDonation } from '@/lib/export';
import { donorAndFor, donorKey, donorStats, monthlyLinksOf, totalsByDonor, type DonorDonation } from '@/lib/donors';
import { beneficiaryFields } from '@/lib/donation-masters';
import { reconcile } from '@/lib/reconcile';
import { selectAll } from '@/lib/select-all';
import type { SpecialOccasion } from '@/lib/types';

// Client change list of 20 Dec 2026, "client round 3" (docs/client-requirements.md). Test names start with the requirement ID.

const src = (f: string) => readFileSync(f, 'utf8');
const code = (f: string) => src(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

const ms = (id: string, extra: Partial<DueSponsor> & { sponsor_id?: string | null } = {}): DueSponsor & { sponsor_id?: string | null } => ({
  id, name: `Monthly ${id}`, phone: '9876543210', status: 'active', start_date: '2026-01-01',
  monthly_amount: null, payment_day: null, sponsor_events: [], reminder_recurrence: null, deleted_at: null, ...extra,
});
const gift = (extra: Partial<DonorDonation>): DonorDonation & DueDonation => ({ amount: 500, donation_date: '2027-03-05', ...extra } as DonorDonation & DueDonation);
const plan = (sponsor: string, key: string, start: string, end: string | null, active = true): OptInPlan =>
  ({ monthly_sponsor_id: sponsor, plan_type: key, start_date: start, end_date: end, active, source: 'app' });

// ---------------------------------------------------------------- C12, C14

test('C12 dashboard: "Not paid this month" is not on the dashboard (it is Donations → Sponsors who have not given)', () => {
  assert.ok(!DASHBOARD_SECTIONS.some((s) => (s.id as string) === 'unpaid-monthly'));
  assert.ok(!dashboardRows().flat().some((id) => (id as string) === 'unpaid-monthly'));
  assert.doesNotMatch(src('app/dashboard/page.tsx'), /UnpaidMonthlyPanel/);
  assert.match(src('app/donations/page.tsx'), /<NotGivenList/);
});

test('C14 dashboard: no "Past" section; the dates card shows upcoming dates only', () => {
  const card = code('components/dashboard/UpcomingPastCards.tsx');
  assert.doesNotMatch(card, />Past<|group === 'past'|last 7 days/i);
  assert.match(card, />Upcoming</);
  assert.equal(DASHBOARD_SECTIONS.find((s) => s.id === 'upcoming-past')?.label, 'Upcoming dates');
});

// ---------------------------------------------------------------- C13

test('C13 sponsors who have not given: no donation in the month AND (monthly plan unpaid OR an occasion in the month)', () => {
  const month = '2027-03-01';
  const monthly = [
    ms('a', { name: 'Anand', monthly_amount: 1000, payment_day: 5 }),         // unpaid, nothing given → listed
    ms('b', { name: 'Bala', monthly_amount: 1000, payment_day: 9 }),          // paid in full → not listed
    ms('c', { name: 'Chitra', monthly_amount: 1000 }),                        // gave part → in Dues, not here
    ms('d', { name: 'Devi', monthly_amount: 800, sponsor_id: 'R2' }),         // linked to Ravi's sponsor record; Ravi gave this month
    ms('e', { name: 'Ezhil', status: 'stopped', monthly_amount: 500 }),       // not active → not listed
  ];
  const donations: (DonorDonation & DueDonation)[] = [
    gift({ monthly_sponsor_id: 'b', amount: 1000, donation_date: '2027-03-09' }),
    gift({ monthly_sponsor_id: 'c', amount: 300, donation_date: '2027-03-02' }),
    gift({ sponsor_id: 'R2', amount: 2000, donation_date: '2027-03-20' }),
    gift({ sponsor_id: 'R3', amount: 100, donation_date: '2027-03-11', received: false }),  // pledged only: not given
    gift({ sponsor_id: 'R4', amount: 100, donation_date: '2027-02-27' }),                   // previous month
  ];
  const rows = sponsorMonthRows(monthly, [], donations as DueDonation[], [], month);
  const sponsors: NotGivenSponsor[] = [
    { id: 'R1', full_name: 'Kumar', phone: '9000000001', sponsorship_amount: 1500 },
    { id: 'R2', full_name: 'Ravi', phone: '9000000002' },
    { id: 'R3', full_name: 'Selvi', phone: null, whatsapp: '9000000003' },
    { id: 'R4', full_name: 'Uma', phone: '9000000004' },
    { id: 'R5', full_name: 'Vel', phone: '9000000005', status: 'archived' },
  ];
  const o = (id: string, sponsor_id: string, extra: Partial<NotGivenOccasion>): NotGivenOccasion =>
    ({ id, sponsor_id, occasion_type: 'Birthday', person_name: '', occasion_date: '1990-03-14', recurring_yearly: true, ...extra });
  const occasions = [
    o('o1', 'R1', { person_name: 'Priya' }),                                       // daughter's birthday 14 Mar → Kumar listed
    o('o2', 'R1', { occasion_type: 'Wedding Anniversary', occasion_date: '2001-03-02' }),
    o('o3', 'R2', {}),                                                             // Ravi gave → not listed
    o('o4', 'R3', { occasion_date: '1980-03-30' }),                                // pledge only → Selvi listed
    o('o5', 'R4', { occasion_date: '1980-04-30' }),                                // not in March
    o('o6', 'R4', { occasion_date: null }),                                        // date not set → never "in the month"
    o('o7', 'R5', {}),                                                             // archived sponsor
  ];
  const links = monthlyLinksOf(monthly);
  const out = notGivenForMonth({ month, monthlyRows: rows, sponsors, occasions, donations, links });
  assert.deepEqual(out.map((r) => [r.kind, r.name, r.phone, r.expected, r.dueDate]), [
    ['regular', 'Kumar', '9000000001', 1500, '2027-03-02'],
    ['monthly', 'Anand', '9876543210', 1000, '2027-03-05'],
    ['regular', 'Selvi', '9000000003', null, '2027-03-30'],
  ]);
  assert.equal(out[0].reason, 'Birthday — Priya, Wedding Anniversary');
  assert.equal(out[0].occasionId, 'o2', 'the earliest occasion in the month');
  // "Given in the month" is by donor: a linked monthly sponsor and sponsor record are one person.
  assert.ok(donorsWhoGave(donations, month, links).has('s:R2'));
  // Page: own column on desktop, stacked on phones; one month selector; Send and Record donation on each row.
  const page = src('app/donations/page.tsx');
  assert.match(page, /lg:grid-cols-\[minmax\(0,1fr\)_24rem\]/);
  assert.match(page, /type="month"/);
  const list = src('components/donations/NotGivenList.tsx');
  for (const part of ['displayPhone', 'amountLabel', 'formatDate(r.dueDate)', "'Send'", '>Record donation<', 'Sponsors who have not given · நன்கொடை அளிக்காதவர்கள்', 'SponsorWishDialog', 'MonthlyRequestPreview']) {
    assert.ok(list.includes(part), part);
  }
});

// ---------------------------------------------------------------- C15, C16

test('C15 star days: opted-in monthly sponsors (standing "Give on star day" tick, changed per month), with a picker', () => {
  const s = [ms('a', { name: 'Anand' }), ms('b', { name: 'Bala' }), ms('c', { name: 'Chitra' })];
  const plans = [
    plan('a', STAR_DAY_KEY, '2026-11-01', null),                      // standing: every month
    plan('b', STAR_DAY_KEY, '2027-01-01', '2027-01-31'),              // January only
    plan('a', STAR_DAY_KEY, '2027-02-01', '2027-02-28', false),       // Anand out for February only
  ];
  assert.deepEqual(optedIn(s, STAR_DAY_KEY, '2026-12-20', plans).map((x) => x.name), ['Anand']);
  assert.deepEqual(optedIn(s, STAR_DAY_KEY, '2027-01-10', plans).map((x) => x.name), ['Anand', 'Bala']);
  assert.deepEqual(optedIn(s, STAR_DAY_KEY, '2027-02-10', plans).map((x) => x.name), []);
  assert.deepEqual(optedIn(s, STAR_DAY_KEY, '2027-03-10', plans).map((x) => x.name), ['Anand'], 'back to the standing choice');
  assert.equal(monthOverride('b', STAR_DAY_KEY, '2027-01-31', plans)?.end_date, '2027-01-31');
  const card = src('components/monthly/StarDaysThisWeekCard.tsx');
  assert.match(card, /optedIn\(base, STAR_DAY_KEY, today, plans\)/);
  assert.match(card, /<OptInPicker[^>]*optKey=\{STAR_DAY_KEY\}/s);
  assert.match(card, /monthBounds\(today\)/, 'the whole current month');
  assert.doesNotMatch(card, /\btruncate\b/, 'full names');
  assert.match(src('components/monthly/MonthlySponsorForm.tsx'), /Give on star day · நட்சத்திர நாளில் நன்கொடை/);
});

test('C16 Amavasai / Pournami: only opted-in sponsors, full names; the form ticks are the standing choice, the card changes one month', () => {
  const s = [
    { ...ms('a', { name: 'Arun Kumar' }) },
    { ...ms('b', { name: 'Bala Subramaniam', reminder_recurrence: 'pournami' }) },
    { ...ms('c', { name: 'Chitra Devi', sponsor_events: [{ event_key: 'amavasai', amount: 300, paksha: 'both' }] }) },
  ];
  const day = { event_key: 'amavasai', on: '2027-03-18', label: { paksha: null } } as never;
  assert.deepEqual(sponsorsForDay(day, s).map((x) => x.name), ['Chitra Devi'], 'not every monthly sponsor any more');
  assert.equal(standingOptIn(s[1], 'pournami'), true);
  assert.equal(isOptedIn(s[0], 'amavasai', '2027-03-18', [plan('a', 'amavasai', '2027-03-01', '2027-03-31')]), true);
  assert.deepEqual(sponsorsForDay(day, s, [plan('a', 'amavasai', '2027-03-01', '2027-03-31'), plan('c', 'amavasai', '2027-03-01', '2027-03-31', false)]).map((x) => x.name), ['Arun Kumar']);
  const card = src('components/monthly/UpcomingObservancesCard.tsx');
  assert.match(card, /<OptInPicker/);
  assert.match(card, /lunarDaysWithSponsors\(.*, plans\)/, 'count and names come from the same opted-in list');
  assert.match(card, /<DaySponsorNames[^>]*showAll/s);
  // The form already captures the standing opt-in per observance (Monthly reminder + Monthly Events ticks).
  assert.match(src('components/monthly/MonthlySponsorForm.tsx'), /<SponsorEventsPicker/);
});

// ---------------------------------------------------------------- C17, C18, C19

test('C17 C18 add an occasion: no required occasion fields; a typed contact phone must still be valid; sponsor contact stays required', () => {
  for (const t of DEFAULT_OCCASION_TYPES) {
    assert.equal(validateDraft(newDraft(t.key), t, { name: 'Ravi' }), null, `${t.key}: an empty row is allowed`);
  }
  const d = { ...newDraft('family_birthday'), contact_phone: '12' };
  assert.match(validateDraft(d, DEFAULT_OCCASION_TYPES.find((t) => t.key === 'family_birthday'), { name: 'Ravi' })!, /valid 10-digit/);
  assert.doesNotMatch(src('components/shared/OccasionFields.tsx'), /text-destructive[^<]*\*/, 'no required markers on the occasion');
  // The sponsor's own contact details stay required in Add Sponsor.
  const form = src('components/shared/SponsorForm.tsx');
  assert.match(form, /Full name is required|full name is required|Name is required/i);
  assert.match(form, /Mobile \(WhatsApp\)/);
});

test('C19 an occasion without a date: saved empty with reminders off, shown as "Date not set" (migration 00039)', () => {
  const type = DEFAULT_OCCASION_TYPES.find((t) => t.key === 'wedding_anniversary');
  const row = draftToRow(newDraft('wedding_anniversary'), type, 's1', { name: 'Ravi' });
  assert.equal(row.occasion_date, null);
  assert.equal((row as { remind?: boolean }).remind, false);
  assert.equal(row.start_date ?? null, null);
  assert.equal(row.person_name, 'Ravi', 'person_name (NOT NULL) falls back to the sponsor');
  const saved = { occasion_type: 'Wedding Anniversary', occasion_date: null, person_name: 'Ravi', relationship: 'Self', recurring_yearly: true, active: true } as unknown as SpecialOccasion;
  assert.equal(occasionDateLine(saved), DATE_NOT_SET);
  assert.equal(nextOccurrenceOf(saved), null);
  assert.equal(getNextOccurrence(null, true), null);
  assert.deepEqual(occasionDatesInMonth({ id: 'x', sponsor_id: 's', occasion_type: 'Birthday', occasion_date: null, recurring_yearly: true }, '2027-03-01'), []);
  const sql = src('supabase/migrations/20261220120000_00039_occasion_date_optional.sql');
  assert.match(sql, /ALTER TABLE special_occasions ALTER COLUMN occasion_date DROP NOT NULL/);
  assert.doesNotMatch(sql.replace(/--.*$/gm, ''), /\b(DELETE|DROP TABLE|TRUNCATE|UPDATE)\b/i, 'no data changed');
  assert.match(src('components/shared/OccasionForm.tsx'), /remind: remind && !!base\.occasion_date/);
});

// ---------------------------------------------------------------- C20

test('C20 monthly report: Sponsor, Donor, For, Event, Event date, Donation date, Amount; totals and distinct donors; rows = the screen for a past month', () => {
  for (const col of ['Sponsor Name', 'Donor (who gave)', 'For', 'Event', 'Event Date', 'Donation Date', 'Amount (₹)']) assert.ok(REPORT_COLUMNS.includes(col as never), col);
  const all = [
    { donation_date: '2026-10-31', amount: 100 },
    { donation_date: '2026-11-01', amount: 200, occasion_date: '2026-10-28' },   // for an October date, given in November
    { donation_date: '2026-11-15', amount: 300, occasion_date: '2026-12-02' },
    { donation_date: '2026-11-30', amount: 400, received: false },
    { donation_date: '2026-12-01', amount: 500 },
  ].map((x, i) => ({ id: `d${i}`, sponsor_id: `s${i % 2}`, sponsors: { full_name: `Name ${i % 2}` }, type: 'Money', ...x }) as unknown as ReportDonation);
  const month = '2026-11-01';
  // What the Donations page shows for November (its month view uses the same filter) …
  const onScreen = all.filter((d) => inReportMonth(d, month)).map((d) => d.id).sort();
  // … is exactly what the export contains.
  const r = buildMonthlyReport(all, [], month, 'Staff');
  assert.equal(r.rows.length, onScreen.length);
  assert.deepEqual(all.filter((d) => inReportMonth(d, month)).map((d) => Number(d.amount)).sort(), r.rows.map((x) => x.amount).sort());
  assert.equal(r.total, 900);
  assert.equal(r.donors, 2, 's0 and s1 (the not-received one is not a donor)');
  const csv = monthlyReportCsvRows(r).map((row) => row.join('|')).join('\n');
  assert.match(csv, /TOTAL\|900/);
  assert.match(csv, /Distinct donors\|2/);
  // The page shares the month and loads every page of rows (one request stops at 1000).
  const page = src('app/donations/page.tsx');
  assert.match(page, /inReportMonth\(\{ donation_date: date \}, dueMonth\)/);
  assert.match(page, /selectAll\(/);
  assert.match(page, /<MonthlyReportDownload compact month=\{dueMonth\.slice\(0, 7\)\}/);
  assert.match(src('components/shared/MonthlyReportDownload.tsx'), /buildMonthlyReport\(.*new Date\(\), links\)/);
});

test('C20 selectAll reads every page', async () => {
  const rows = Array.from({ length: 2345 }, (_, i) => i);
  const { data, error } = await selectAll((from, to) => Promise.resolve({ data: rows.slice(from, to + 1), error: null }));
  assert.equal(error, null);
  assert.equal(data.length, 2345);
});

// ---------------------------------------------------------------- C21

test('C21 reconciliation: sponsor records, monthly only, linked pairs, distinct people, family, donors, duplicates and missing links', () => {
  const r = reconcile({
    sponsors: [
      { id: 's1', full_name: 'Ravi Kumar', phone: '98765 43210' },
      { id: 's2', full_name: 'Meena', whatsapp: '+91 91234 56789' },
      { id: 's3', full_name: 'Ravi  kumar', phone: '9876543210' },           // same phone as s1: duplicate
      { id: 's4', full_name: 'Old', status: 'archived' },
    ],
    monthly: [
      { id: 'm1', name: 'Ravi Kumar', phone: '9876543210', sponsor_id: 's1' },  // linked pair
      { id: 'm2', name: 'Meena', phone: '9123456789', sponsor_id: null },       // same person as s2, not linked
      { id: 'm3', name: 'Arun', phone: '9000000000', sponsor_id: null },
      { id: 'm4', name: 'Gone', deleted_at: '2026-01-01' },
    ],
    familyMembers: 12,
    monthlyFamilyMembers: 3,
    donations: [gift({ sponsor_id: 's1' }), gift({ monthly_sponsor_id: 'm1' }), gift({ monthly_sponsor_id: 'm3' }), gift({ sponsor_name: 'Walk-in' })],
  });
  assert.deepEqual(
    [r.sponsorRecords, r.sponsorActive, r.monthlyRecords, r.linkedPairs, r.monthlyOnly, r.peopleRecords, r.distinctPeople, r.familyMembers, r.monthlyFamilyMembers, r.distinctDonors, r.donations],
    [4, 3, 3, 1, 2, 6, 4, 12, 3, 3, 4],
  );
  assert.deepEqual(r.duplicates.map((g) => g.map((p) => p.id).sort()), [['s1', 's3'], ['m2', 's2']].map((g) => g.sort()));
  assert.deepEqual(r.missingLinks.map((x) => [x.monthly.id, x.sponsor.id]), [['m2', 's2']]);
  const page = src('app/reports/page.tsx');
  assert.match(page, /appUser\?\.role === 'admin' && <ReconciliationCard/, 'admin only');
  assert.doesNotMatch(code('components/reports/ReconciliationCard.tsx'), /\.(insert|update|delete|upsert)\(/, 'read-only');
});

// ---------------------------------------------------------------- C22, C23

test('C22 sponsors given = distinct donors; every donation is counted; a donor giving for family members is one donor', () => {
  const links = monthlyLinksOf([{ id: 'm1', sponsor_id: 's1' }]);
  const list = [
    gift({ sponsor_id: 's1', amount: 1000 }),                                                      // his birthday
    gift({ sponsor_id: 's1', amount: 500, beneficiary_type: 'family_member', in_name_of: 'Arun', beneficiary_relation: 'Son' }),
    gift({ sponsor_id: 's1', amount: 500, beneficiary_type: 'family_member', in_name_of: 'Lakshmi', beneficiary_relation: 'Wife' }),
    gift({ sponsor_id: 's1', amount: 500, beneficiary_type: 'family_member', in_name_of: 'Amma, Appa', beneficiary_relation: null }),
    gift({ monthly_sponsor_id: 'm1', amount: 1000 }),                                              // his monthly record (linked)
    gift({ sponsor_id: 's2', amount: 250 }),
    gift({ sponsor_id: 's3', amount: 250, received: false }),                                      // pledged, not given
  ];
  assert.deepEqual(donorStats(list, links), { donations: 6, donors: 2 });
  assert.equal(donorKey(list[4], links), 's:s1');
  assert.equal(totalsByDonor(list, links).get('s1'), 3500);
  assert.match(src('app/donations/page.tsx'), /Sponsors given · நன்கொடையாளர்கள்/);
  assert.match(src('app/reports/page.tsx'), /Sponsors given \$\{report\.monthDonors\}/);
  assert.match(src('app/sponsors/page.tsx'), /totalsByDonor\(/);
});

test('C23 recording a donation: self → his own name; for family → his name as donor, the member as "For" (no new columns)', () => {
  const self = { sponsor_id: 's1', sponsors: { full_name: 'Ravi' }, donation_date: '2027-03-01', ...beneficiaryFields('self', []) };
  assert.deepEqual([donorAndFor(self).donor, donorAndFor(self).forLabel], ['Ravi', 'Self']);
  const fam = { sponsor_id: 's1', sponsors: { full_name: 'Ravi' }, donation_date: '2027-03-01', ...beneficiaryFields('family_member', [{ id: 'f1', name: 'Arun', relation: 'Son' }]) };
  assert.deepEqual([donorAndFor(fam).donor, donorAndFor(fam).forLabel], ['Ravi', 'Arun (Son)']);
  assert.equal(donorKey(fam), donorKey(self), 'the same donor');
  // The existing columns (migrations 00033, 00035, 00038) carry it: nothing new in this round's migration.
  assert.doesNotMatch(src('supabase/migrations/20261220120000_00039_occasion_date_optional.sql'), /donations/);
});

// ---------------------------------------------------------------- C24

test('C24 every screen fits 375–1920 px: dialogs have a max height and scroll inside; tables scroll in their own container', () => {
  for (const f of ['components/ui/dialog.tsx', 'components/ui/alert-dialog.tsx']) {
    assert.match(src(f), /max-h-\[90vh\] overflow-y-auto overflow-x-hidden/, f);
  }
  for (const f of ['components/monthly/MonthlySponsorTable.tsx', 'components/reports/DonationAnalysisCard.tsx', 'components/monthly/MonthlySponsorDetailDrawer.tsx']) {
    const s = src(f);
    const at = Array.from(s.matchAll(/<table/g)).map((m) => m.index!);
    assert.ok(at.length > 0, f);
    // The box right around each table scrolls sideways (overflow-x-auto within the few lines before it).
    for (const i of at) assert.match(s.slice(Math.max(0, i - 300), i), /overflow-x-auto/, `${f}: table at ${i} in a horizontal scroll box`);
  }
  // No fixed widths wider than a 375 px phone on the listed screens.
  for (const f of ['app/dashboard/page.tsx', 'app/sponsors/page.tsx', 'app/monthly-sponsors/page.tsx', 'app/donations/page.tsx', 'app/reports/page.tsx',
    'components/shared/SponsorForm.tsx', 'components/shared/RecordDonationDialog.tsx', 'components/donations/NotGivenList.tsx',
    'components/monthly/StarDaysThisWeekCard.tsx', 'components/monthly/UpcomingObservancesCard.tsx', 'components/reports/ReconciliationCard.tsx']) {
    const s = src(f);
    for (const m of Array.from(s.matchAll(/\b(?:min-)?w-\[(\d+)px\]/g))) assert.ok(Number(m[1]) <= 343, `${f}: ${m[0]}`);
    for (const m of Array.from(s.matchAll(/\b(?:min-)?w-(\d+)\b/g))) assert.ok(Number(m[1]) <= 80, `${f}: ${m[0]} (${Number(m[1]) * 4}px)`);
  }
  // The Donations grid lets its columns shrink (no overflow from long names).
  assert.match(src('app/donations/page.tsx'), /minmax\(0,1fr\)/);
});

// ---------------------------------------------------------------- F1

test('F1 no hardcoded names, festivals, dates or months in this round\'s code', () => {
  for (const f of ['lib/not-given.ts', 'lib/opt-ins.ts', 'lib/opt-ins-store.ts', 'lib/donors.ts', 'lib/reconcile.ts', 'lib/select-all.ts',
    'components/donations/NotGivenList.tsx', 'components/reports/ReconciliationCard.tsx', 'components/monthly/OptInPicker.tsx',
    'components/monthly/StarDaysThisWeekCard.tsx']) {
    const c = code(f);
    assert.doesNotMatch(c, /\b20\d\d-\d\d-\d\d\b/, `${f}: fixed date`);
    assert.doesNotMatch(c, /\b(January|February|March|April|June|July|August|September|October|November|December)\b/, `${f}: month name`);
    assert.doesNotMatch(c, /amavasai|pournami|ekadashi|pradosham|deepavali|pongal/i, `${f}: festival name`);
  }
  // Any month works: the not-given list for a month years away.
  const far = notGivenForMonth({
    month: '2033-08-01', monthlyRows: sponsorMonthRows([ms('a', { monthly_amount: 100, payment_day: 31 })], [], [], [], '2033-08-01'),
    sponsors: [], occasions: [], donations: [],
  });
  assert.deepEqual(far.map((r) => r.dueDate), ['2033-08-31']);
});

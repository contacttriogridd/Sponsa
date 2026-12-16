import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DASHBOARD_SECTIONS, dashboardRows, isSectionVisible } from '@/lib/dashboard-sections';
import { duePanelView, groupDue, isMonthlyPlanDue, type DueContact, type DueReminderRow } from '@/lib/reminders-due';
import { peopleByCategory, categoryCounts } from '@/lib/sponsor-categories';
import { isUnsavedPerson, mergeFamilyPeople, personByName } from '@/lib/family-people';
import {
  amountForMonth, dueDateForMonth, monthlyCollection, sponsorMonthRows, unpaidForMonth,
  type DueDonation, type DueEvent, type DueSponsor,
} from '@/lib/monthly-dues';
import { sponsorsForDay, visibleNames } from '@/lib/day-sponsors';
import type { SpecialOccasion } from '@/lib/types';

// Client change list of 16 Dec 2026 (docs/client-requirements.md). Test names start with the requirement ID.

// ---------------------------------------------------------------- fixtures

const ms = (id: string, extra: Partial<DueSponsor> = {}): DueSponsor => ({
  id, name: `Sponsor ${id}`, phone: '9876543210', status: 'active', start_date: '2026-01-01',
  monthly_amount: null, payment_day: null, sponsor_events: [], reminder_recurrence: null, deleted_at: null, ...extra,
});
const ev = (event_key: string, on: string): DueEvent => ({ event_key, on, label: { paksha: null } } as unknown as DueEvent);
const don = (monthly_sponsor_id: string, amount: number, donation_date: string, extra: Partial<DueDonation> = {}): DueDonation => ({ monthly_sponsor_id, amount, donation_date, ...extra });
const amavasaiPlan = (amount: number | null) => [{ event_key: 'amavasai', amount, paksha: 'both' }];

const occ = (sponsor_id: string, extra: Record<string, unknown>) => ({
  id: `${sponsor_id}-${Math.random()}`, sponsor_id, active: true, person_name: '', relationship: 'Self', family_member_id: null,
  occasion_type: 'Birthday', occasion_type_key: null, occasion_name_en: null, notes: null, occasion_date: '1990-01-01', ...extra,
}) as unknown as SpecialOccasion;

const contact = (id: string, kind: 'monthly' | 'regular'): DueContact => ({ id, kind, name: `Sponsor ${id}`, phone: '9876543210', monthly_amount: 500, payment_day: 5, status: 'active' });
const row = (id: string, owner: string, due: string, extra: Partial<DueReminderRow> = {}): DueReminderRow => ({
  id, owner_id: owner, monthly_sponsor_id: owner, sponsor_id: null, reason_key: 'fixed_day', reason_label: 'Monthly Sponsorship',
  due_date: due, status: 'pending', amount: 500, ...extra,
} as DueReminderRow);
const dueFixture = () => {
  const today = '2026-12-16';
  const rows = [
    row('m-over', 'm1', '2026-12-10'),
    row('m-today', 'm2', '2026-12-16'),
    row('occ-today', 's1', '2026-12-16', { reason_key: 'self_birthday', occasion_id: 'o1', monthly_sponsor_id: null, sponsor_id: 's1' }),
    row('ama-week', 'm1', '2026-12-19', { reason_key: 'amavasai', reason_label: 'Amavasai', observance_id: 'x1' }),
    row('m-week', 'm3', '2026-12-20'),
  ];
  return groupDue(rows, [contact('m1', 'monthly'), contact('m2', 'monthly'), contact('m3', 'monthly'), contact('s1', 'regular')], today, 7);
};

// ---------------------------------------------------------------- C1

test('C1 family members: saved members, relatives from occasions and linked monthly sponsors are listed once, head and Self left out', () => {
  const saved = [{ id: 'fm1', name: 'Magizh', relation: 'Daughter' }];
  const people = mergeFamilyPeople(saved, [
    { id: 'occ:1', name: 'magizh ', relation: 'Daughter' },   // same person as a saved member
    { id: 'occ:2', name: 'Arun', relation: 'Son' },           // relative saved only on an occasion
    { id: 'occ:3', name: 'Ravi', relation: 'Self' },          // the sponsor's own birthday
    { id: 'ms:9', name: 'Lakshmi', relation: 'Wife' },        // linked monthly sponsor
    { id: 'mfm:4', name: 'Ravi Kumar', relation: 'Father' },  // the head himself
    { id: 'occ:5', name: '  ', relation: 'Son' },
  ], 'Ravi Kumar');
  assert.deepEqual(people.map((p) => p.name), ['Magizh', 'Arun', 'Lakshmi']);
  assert.equal(people[0].id, 'fm1', 'saved member keeps its id');
  assert.ok(!isUnsavedPerson('fm1'));
  assert.ok(isUnsavedPerson(people[1].id) && isUnsavedPerson(people[2].id), 'others are saved to the sponsor when first picked');
  assert.equal(personByName(people, 'ARUN')?.id, 'occ:2', 'an occasion finds its person by name');
  // A sponsor with truly no family: nothing listed, so the inline "Add one now" shows.
  assert.deepEqual(mergeFamilyPeople([], [], 'Ravi'), []);
});

// ---------------------------------------------------------------- C2

test('C2 sponsor count: every category has its count and every person by name, under their sponsor', () => {
  const sponsors = [{ id: 's1', full_name: 'Ravi Kumar' }, { id: 's2', full_name: 'Preethi' }];
  const groups = peopleByCategory(sponsors, [
    occ('s1', { person_name: 'Ravi Kumar', occasion_type_key: 'self_birthday' }),
    occ('s1', { person_name: 'Magizh', relationship: 'Daughter', occasion_type_key: 'family_birthday' }),
    occ('s1', { person_name: 'Lakshmi', relationship: 'Wife', occasion_type_key: 'family_birthday' }),
    occ('s1', { person_name: 'Ravi Kumar', occasion_type: 'Wedding Anniversary', occasion_type_key: 'wedding_anniversary' }),
    occ('s2', { person_name: '', occasion_type_key: 'self_birthday' }),
    occ('s2', { person_name: 'Late Sri Raman', relationship: 'Father', occasion_type: 'Death Anniversary', occasion_type_key: 'death_anniversary' }),
    occ('s2', { person_name: 'Shop opening', occasion_type: 'Other', occasion_type_key: 'business_anniversary', occasion_name_en: 'Shop opening day' }),
    occ('s2', { person_name: '', occasion_type_key: 'self_birthday' }),               // same person twice: listed once
    occ('s3', { person_name: 'Not listed', occasion_type_key: 'self_birthday' }),     // sponsor not in the list
    occ('s1', { person_name: 'Old', occasion_type_key: 'self_birthday', active: false }),
  ]);
  assert.deepEqual(groups.map((g) => g.label), ['Birthday', 'Child Birthday', 'Wedding Anniversary', 'Death Anniversary', 'Other Events']);
  const by = Object.fromEntries(groups.map((g) => [g.key, g.people.map((p) => p.name)]));
  assert.deepEqual(by.birthday, ['Lakshmi', 'Preethi', 'Ravi Kumar']);
  assert.deepEqual(by.child_birthday, ['Magizh']);
  assert.deepEqual(by.wedding_anniversary, ['Ravi Kumar']);
  assert.deepEqual(by.death_anniversary, ['Late Sri Raman']);
  assert.deepEqual(by.other, ['Shop opening']);
  assert.deepEqual(categoryCounts(groups), { birthday: 3, child_birthday: 1, wedding_anniversary: 1, death_anniversary: 1, other: 1 });
  assert.equal(groups[1].people[0].sponsorName, 'Ravi Kumar');
  assert.equal(groups[1].people[0].relation, 'Daughter');
});

// ---------------------------------------------------------------- C3

test('C3 unpaid monthly sponsors: every monthly sponsor not paid this month, with phone, amount and due date', () => {
  const month = '2026-12-01';
  const sponsors = [
    ms('a', { name: 'Anand', monthly_amount: 1000, payment_day: 5 }),
    ms('b', { name: 'Bala', monthly_amount: 500, payment_day: 10 }),          // paid by donation
    ms('c', { name: 'Chitra', sponsor_events: amavasaiPlan(500) }),           // event plan, due on the month's Amavasai
    ms('d', { name: 'Devi' }),                                                 // no amount at all
    ms('e', { name: 'Ezhil', monthly_amount: 700, status: 'stopped' }),       // not active
    ms('f', { name: 'Faiz', monthly_amount: 900, payment_day: 3 }),           // marked paid
  ];
  const rows = sponsorMonthRows(sponsors, [{ monthly_sponsor_id: 'f', month, status: 'paid' }], [don('b', 500, '2026-12-09')], [ev('amavasai', '2026-12-19')], month);
  const unpaid = unpaidForMonth(rows);
  assert.deepEqual(unpaid.map((r) => r.sponsor.name), ['Anand', 'Chitra', 'Devi']);
  assert.deepEqual(unpaid.map((r) => [r.sponsor.phone, r.amount, r.dueDate]), [
    ['9876543210', 1000, '2026-12-05'], ['9876543210', 500, '2026-12-19'], ['9876543210', null, null],
  ]);
});

// ---------------------------------------------------------------- C4

test('C4 dashboard: no Overdue section and no "Send all due"; Today / This week still shown', () => {
  assert.equal(isSectionVisible('due-overdue'), false);
  assert.equal(isSectionVisible('due-send-all'), false);
  assert.equal(isSectionVisible('due-reminders'), true);
  const view = duePanelView(dueFixture(), { showOverdue: isSectionVisible('due-overdue'), showSendAll: isSectionVisible('due-send-all'), monthlyOnly: false });
  assert.deepEqual(view.overdue, []);
  assert.deepEqual(view.sendAll, []);
  assert.deepEqual(view.today.map((i) => i.row.id), ['m-today', 'occ-today']);
  assert.deepEqual(view.week.map((i) => i.row.id), ['ama-week', 'm-week']);
});

// ---------------------------------------------------------------- C5, C6, F2

test('C5 C6 F2 dashboard sections come from one config; Recent donations, Follow-ups and Overdue are hidden by default', () => {
  for (const id of ['recent-donations', 'follow-ups', 'due-overdue'] as const) assert.equal(isSectionVisible(id), false, id);
  const shown = dashboardRows().flat();
  assert.ok(!shown.includes('recent-donations') && !shown.includes('follow-ups'));
  assert.ok(shown.includes('unpaid-monthly') && shown.includes('sponsor-breakdown') && shown.includes('observances'));
  assert.ok(!shown.includes('due-overdue'), 'parts of a section are not blocks of their own');
  // Turning a section back on is a config change only.
  const flipped = DASHBOARD_SECTIONS.map((s) => (s.id === 'follow-ups' ? { ...s, visible: true } : s));
  assert.deepEqual(dashboardRows(flipped).find((r) => r.includes('follow-ups')), ['upcoming-past', 'follow-ups']);
  // The dashboard page renders through the config.
  const page = readFileSync('app/dashboard/page.tsx', 'utf8');
  assert.match(page, /dashboardRows\(\)/);
});

// ---------------------------------------------------------------- C7

test('C7 Amavasai / Pournami and star days list every monthly sponsor by full name, no "+N more"', () => {
  const sponsors = Array.from({ length: 21 }, (_, i) => ({ ...ms(`s${i}`, { name: `Full Name Number ${String(i).padStart(2, '0')}` }), sponsor_events: [] }));
  const names = sponsorsForDay({ event_key: 'amavasai', on: '2026-12-19', label: { paksha: null } } as never, sponsors);
  assert.equal(names.length, 21);
  assert.deepEqual(visibleNames(names, true), { shown: names, more: 0 }, 'shown in full');
  const card = readFileSync('components/monthly/UpcomingObservancesCard.tsx', 'utf8');
  assert.match(card, /<DaySponsorNames[^>]*showAll/s, 'the dashboard card asks for every name');
  const star = readFileSync('components/monthly/StarDaysThisWeekCard.tsx', 'utf8');
  assert.doesNotMatch(star, /\btruncate\b/, 'star-day names are not cut short');
});

// ---------------------------------------------------------------- C8

test('C8 per-sponsor table: amount, this-month status, received this year and balance due', () => {
  const month = '2026-12-01';
  const sponsors = [
    ms('a', { name: 'Anand', monthly_amount: 1000 }),
    ms('b', { name: 'Bala', monthly_amount: 1000 }),
    ms('c', { name: 'Chitra' }),
  ];
  const donations = [
    don('a', 1000, '2026-12-02'), don('a', 1000, '2026-11-02'), don('a', 1000, '2025-12-02'),  // last year: not this year
    don('b', 400, '2026-03-02'),
    don('c', 500, '2026-06-02'),
    don('b', 999, '2026-12-01', { received: false }),                                         // pledged, not received
  ];
  const rows = sponsorMonthRows(sponsors, [], donations, [], month);
  assert.deepEqual(rows.map((r) => [r.sponsor.name, r.amount, r.status, r.receivedThisYear, r.balanceDue]), [
    ['Anand', 1000, 'paid', 2000, 0],
    ['Bala', 1000, 'unpaid', 400, 1000],
    ['Chitra', null, 'not_set', 500, null],
  ]);
});

// ---------------------------------------------------------------- C9

test('C9 monthly dues on the Monthly Sponsors page: monthly sponsors\' plan dues only, overdue included', () => {
  const view = duePanelView(dueFixture(), { showOverdue: true, showSendAll: false, monthlyOnly: true });
  assert.deepEqual(view.overdue.map((i) => i.row.id), ['m-over']);
  assert.deepEqual(view.today.map((i) => i.row.id), ['m-today']);
  assert.deepEqual(view.week.map((i) => i.row.id), ['m-week']);
  assert.ok([...view.overdue, ...view.today, ...view.week].every(isMonthlyPlanDue));
  const page = readFileSync('app/monthly-sponsors/page.tsx', 'utf8');
  assert.match(page, /<DueRemindersPanel monthlyOnly/);
});

// ---------------------------------------------------------------- C10

test('C10 Monthly Collection: expected from amounts (monthly, else event plan), pending = expected − collected, not-set counted apart', () => {
  const month = '2026-12-01';
  // The reported case: 21 active sponsors with no monthly amount and ₹500 on their Amavasai plan, ₹10,500 collected.
  const sponsors = Array.from({ length: 21 }, (_, i) => ms(`s${i}`, { sponsor_events: amavasaiPlan(500) }));
  const donations = sponsors.map((s) => don(s.id, 500, '2026-12-05'));
  const c = monthlyCollection(sponsors, donations, [ev('amavasai', '2026-12-19')], month);
  assert.deepEqual(c, { activeCount: 21, expected: 10500, notSetCount: 0, collected: 10500, pending: 0 });

  const mixed = [ms('a', { monthly_amount: 1000 }), ms('b', { sponsor_events: amavasaiPlan(500) }), ms('c'), ms('d', { monthly_amount: 300, status: 'paused' })];
  const m = monthlyCollection(mixed, [don('a', 400, '2026-12-03')], [ev('amavasai', '2026-12-19')], month);
  assert.deepEqual(m, { activeCount: 3, expected: 1500, notSetCount: 1, collected: 400, pending: 1100 });

  // No amounts anywhere: "Amount not set", never ₹0.
  const none = monthlyCollection([ms('x'), ms('y')], [], [], month);
  assert.equal(none.expected, null);
  assert.equal(none.pending, null);
  assert.equal(none.notSetCount, 2);
});

// ---------------------------------------------------------------- F1

test('F1 no hardcoded months, dates or events: any month and any calendar event work from data', () => {
  // A month years away, an Ekadashi plan with twice-a-month dates, a payment day of 31 in a 30-day month.
  const s = ms('z', { sponsor_events: [{ event_key: 'ekadashi', amount: 250, paksha: 'both' }] });
  const events = [ev('ekadashi', '2031-04-08'), ev('ekadashi', '2031-04-23'), ev('ekadashi', '2031-05-07'), ev('pournami', '2031-04-13')];
  assert.equal(amountForMonth(s, events, '2031-04-01'), 500);
  assert.equal(dueDateForMonth(s, events, '2031-04-01'), '2031-04-08');
  assert.equal(amountForMonth(s, events, '2031-06-01'), null, 'no dates in the calendar → not set, not ₹0');
  assert.equal(dueDateForMonth(ms('p', { payment_day: 31 }), [], '2031-04-01'), '2031-04-30');
  // The new code has no fixed dates, month names or festival names.
  for (const f of ['lib/monthly-dues.ts', 'lib/sponsor-categories.ts', 'lib/family-people.ts', 'lib/dashboard-sections.ts',
    'components/dashboard/UnpaidMonthlyPanel.tsx', 'components/monthly/MonthlySponsorTable.tsx', 'components/shared/SponsorCategoryBreakdown.tsx']) {
    const code = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\b20\d\d-\d\d-\d\d\b/, `${f}: fixed date`);
    assert.doesNotMatch(code, /\b(January|February|March|April|June|July|August|September|October|November|December)\b/, `${f}: month name`);
    assert.doesNotMatch(code, /amavasai|pournami|ekadashi|pradosham|deepavali|pongal/i, `${f}: festival name`);
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { duePanelSections, groupDue, isMonthlyPlanDue, type DueContact, type DueReminderRow } from '@/lib/reminders-due';
import { sponsorTotal, unlinkedMonthly } from '@/lib/sponsor-totals';
import { draftToRow, newDraft, selfBirthdayDraft, syncSelfBirthday, validateDraft } from '@/lib/occasion-draft';

// ---------------------------------------------------------------- 1. Birthday category → the sponsor's own birthday

test('Birthday: the own-birthday occasion takes the name and date of birth already typed', () => {
  const sponsor = { name: 'Preethi Kumar ', dob: '1990-03-14' };
  const d = selfBirthdayDraft(newDraft('self_birthday'), sponsor);
  assert.equal(d.type_key, 'self_birthday', 'not the family-birthday layout');
  assert.equal(d.person_name, 'Preethi Kumar');
  assert.equal(d.occasion_date, '1990-03-14');
  assert.equal(validateDraft(d, undefined, sponsor), null);
  const row = draftToRow(d, undefined, 'sp1', sponsor);
  assert.equal(row.person_name, 'Preethi Kumar');
  assert.equal(row.occasion_date, '1990-03-14');
});

test('Birthday: changing the name / date of birth above updates the unsaved own birthday; family birthdays stay separate', () => {
  const prev = { name: 'Preethi', dob: '1990-03-14' };
  const own = selfBirthdayDraft(newDraft('self_birthday'), prev);
  const family = { ...newDraft('family_birthday', '2015-06-01'), person_name: 'Magizh', relationship: 'Daughter' };
  const next = syncSelfBirthday([own, family], prev, { name: 'Preethi Kumar', dob: '1990-03-15' });
  assert.equal(next[0].occasion_date, '1990-03-15');
  assert.equal(next[0].person_name, 'Preethi Kumar');
  assert.deepEqual(next[1], family, 'family birthday untouched');
  // A date changed by hand in the occasion is kept.
  const edited = { ...own, occasion_date: '1990-04-01' };
  assert.equal(syncSelfBirthday([edited], prev, { name: 'Preethi', dob: '1990-03-20' })[0].occasion_date, '1990-04-01');
  // A saved occasion is never changed here.
  const saved = { ...own, id: 'occ1' };
  assert.equal(syncSelfBirthday([saved], prev, { name: 'X', dob: '2000-01-01' })[0], saved);
});

// ---------------------------------------------------------------- 3. Overdue and "Send all due" = monthly sponsor plans only

const contact = (id: string, kind: 'monthly' | 'regular', extra: Partial<DueContact> = {}): DueContact => ({
  id, kind, name: `Sponsor ${id}`, phone: '9876543210', monthly_amount: 1000, payment_day: 5, status: 'active', ...extra,
});
const row = (id: string, owner: string, due: string, extra: Partial<DueReminderRow> = {}): DueReminderRow => ({
  id, owner_id: owner, monthly_sponsor_id: owner, sponsor_id: null, reason_key: 'fixed_day', reason_label: 'Monthly Sponsorship',
  due_date: due, status: 'pending', amount: 1000, ...extra,
} as DueReminderRow);

test('Overdue holds monthly sponsor plans only; occasions and special days stay in Today / This week; N = rows sent', () => {
  const today = '2026-12-15';
  const rows = [
    row('m-over', 'm1', '2026-12-10'),                                                             // monthly plan, overdue → Overdue
    row('m-nophone', 'm4', '2026-12-11'),                                                          // monthly plan, overdue, bad number
    row('ama-over', 'm2', '2026-12-12', { reason_key: 'amavasai', reason_label: 'Amavasai', observance_id: 'o1' }), // special day, past
    row('occ-over', 's1', '2026-12-13', { reason_key: 'self_birthday', occasion_id: 'oc1', monthly_sponsor_id: null, sponsor_id: 's1' }), // occasion, past
    row('m-today', 'm3', '2026-12-15'),                                                            // monthly plan today
    row('occ-today', 's2', '2026-12-15', { reason_key: 'family_birthday', occasion_id: 'oc2', monthly_sponsor_id: null, sponsor_id: 's2' }),
    row('pour-week', 'm2', '2026-12-17', { reason_key: 'pournami', reason_label: 'Pournami', observance_id: 'o2' }),
  ];
  const contacts = [contact('m1', 'monthly'), contact('m2', 'monthly'), contact('m3', 'monthly'), contact('m4', 'monthly', { phone: '12' }),
    contact('s1', 'regular'), contact('s2', 'regular')];
  const p = duePanelSections(groupDue(rows, contacts, today, 7));
  assert.deepEqual(p.overdue.map((i) => i.row.id), ['m-over', 'm-nophone']);
  assert.deepEqual(p.today.map((i) => i.row.id), ['m-today', 'occ-today']);
  assert.deepEqual(p.week.map((i) => i.row.id), ['pour-week']);
  assert.ok(p.overdue.every(isMonthlyPlanDue));
  // "Send all due (N)": exactly the monthly plan rows with a valid number, and N is that list's length.
  assert.deepEqual(p.sendAll.map((i) => i.row.id), ['m-over', 'm-today']);
  assert.ok(p.sendAll.every((i) => i.contact.kind === 'monthly' && i.validPhone));
});

// ---------------------------------------------------------------- 2. Sponsor totals count every sponsor record

test('Total sponsors: every regular sponsor record + monthly sponsors not linked to one; family members never counted', () => {
  // Three regular sponsors from the same family (same surname / phone) stay three records.
  const sponsors = [
    { id: 's1', status: 'active' }, { id: 's2', status: 'active' }, { id: 's3', status: 'active' }, { id: 's4', status: 'archived' },
  ];
  const monthly = [
    { id: 'm1', status: 'active', sponsor_id: 's1' },               // same person as s1: not counted twice
    { id: 'm2', status: 'active', sponsor_id: null },               // monthly only: counted
    { id: 'm3', status: 'active', sponsor_id: null, deleted_at: '2026-12-01' }, // deleted: not counted
    { id: 'm4', status: 'stopped', sponsor_id: null },              // stopped: counted under Archived / All
  ];
  assert.equal(sponsorTotal(sponsors, monthly, 'active'), 4);
  assert.equal(sponsorTotal(sponsors, monthly, 'archived'), 2);
  assert.equal(sponsorTotal(sponsors, monthly, 'all'), 6);
  assert.deepEqual(unlinkedMonthly(monthly).map((m) => m.id), ['m2']);
  assert.equal(sponsorTotal([], [], 'all'), 0);
});

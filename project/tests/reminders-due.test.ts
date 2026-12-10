import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  groupDue, planDueDates, mergeGenerated, generateWindow, istToday, endOfNextMonth, showFrom,
  occasionReminderMessage, type DueContact, type DueReminderRow,
} from '@/lib/reminders-due';
import { donationPresetFor, reasonTitle } from '@/lib/reminder-actions';

const contact = (id: string, extra: Partial<DueContact> = {}): DueContact => ({
  id, kind: 'monthly', name: `Sponsor ${id}`, phone: '9876543210', monthly_amount: 1000, payment_day: 5, status: 'active', ...extra,
});

const row = (id: string, owner: string, due: string, extra: Partial<DueReminderRow> = {}): DueReminderRow => ({
  id, owner_id: owner, monthly_sponsor_id: owner, sponsor_id: null, reason_key: 'fixed_day', reason_label: 'Monthly Sponsorship',
  due_date: due, status: 'pending', amount: 1000, ...extra,
} as DueReminderRow);

test('groupDue: overdue / today / this week; sent, received, skipped and inactive hidden', () => {
  const today = '2026-12-10';
  const rows = [
    row('a', 'm1', '2026-12-05'),                       // overdue
    row('b', 'm2', '2026-12-10'),                       // today
    row('c', 'm3', '2026-12-14'),                       // this week
    row('d', 'm4', '2026-12-25'),                       // too far ahead
    row('e', 'm5', '2026-12-10', { status: 'sent' }),   // already sent
    row('f', 'm6', '2026-12-10', { status: 'donated' }),
    row('g', 'm7', '2026-12-10', { status: 'skipped' }),
    row('h', 'm8', '2026-12-10'),                       // inactive sponsor
    row('i', 'm9', '2026-11-01'),                       // older than two weeks
    row('b2', 'm2', '2026-12-10'),                      // duplicate key
  ];
  const contacts = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm9'].map((id) => contact(id)).concat(contact('m8', { status: 'inactive' }));
  const g = groupDue(rows, contacts, today);
  assert.deepEqual(g.overdue.map((i) => i.row.id), ['a']);
  assert.deepEqual(g.today.map((i) => i.row.id), ['b']);
  assert.deepEqual(g.week.map((i) => i.row.id), ['c']);
});

test('groupDue: Amavasai shows from N days before (Settings), not a week', () => {
  const ama = row('x', 'm1', '2026-12-19', { reason_key: 'amavasai', reason_label: 'Amavasai', observance_id: 'o1' });
  assert.equal(showFrom(ama, 2), '2026-12-17');
  assert.equal(groupDue([ama], [contact('m1')], '2026-12-16', 2).week.length, 0);
  assert.equal(groupDue([ama], [contact('m1')], '2026-12-17', 2).week.length, 1);
});

test('planDueDates: day of month (clamped), Amavasai with paksha filter, hidden dates skipped', () => {
  const p = { id: 'p', owner_id: 'm1', plan_type: 'fixed_day', day_of_month: 31, active: true };
  assert.deepEqual(planDueDates(p, '2026-12-01', '2027-02-28', []), ['2026-12-31', '2027-01-31', '2027-02-28']);
  const obs = [
    { on: '2026-12-19', event_key: 'amavasai' },
    { on: '2027-01-07', event_key: 'amavasai' },
    { on: '2027-01-20', event_key: 'amavasai', is_hidden: true },
    { on: '2026-12-23', event_key: 'pournami' },
    { on: '2026-12-11', event_key: 'ekadashi', paksha: 'theipirai' },
    { on: '2026-12-26', event_key: 'ekadashi', paksha: 'valarpirai' },
  ];
  assert.deepEqual(planDueDates({ ...p, plan_type: 'amavasai', day_of_month: null }, '2026-12-01', '2027-01-31', obs), ['2026-12-19', '2027-01-07']);
  assert.deepEqual(planDueDates({ ...p, plan_type: 'ekadashi', day_of_month: null, paksha: 'valarpirai' }, '2026-12-01', '2027-01-31', obs), ['2026-12-26']);
  assert.deepEqual(planDueDates({ ...p, active: false }, '2026-12-01', '2027-01-31', obs), []);
});

test('mergeGenerated: running the generator twice adds nothing (dedupe)', () => {
  const fresh = [
    { owner_id: 'm1', reason_key: 'fixed_day', due_date: '2026-12-05', beneficiary_key: '' },
    { owner_id: 'm1', reason_key: 'birthday', due_date: '2026-12-05', beneficiary_key: 'magizh' },
  ];
  const first = mergeGenerated([], fresh);
  assert.equal(first.added.length, 2);
  const second = mergeGenerated(first.added, fresh);
  assert.equal(second.added.length, 0);
  assert.equal(second.total, 2);
});

test('generate window and IST today', () => {
  assert.deepEqual(generateWindow('2026-12-10'), { p_from: '2026-11-26', p_to: '2027-01-31' });
  assert.equal(endOfNextMonth('2027-01-15'), '2027-02-28');
  // 19:00 UTC on 9 Dec is 00:30 on 10 Dec in India.
  assert.equal(istToday(Date.UTC(2026, 11, 9, 19, 0)), '2026-12-10');
});

test('occasion reminder text names the beneficiary and reason', () => {
  const r = row('r', 's1', '2026-12-12', { reason_key: 'birthday', reason_label: 'Birthday', occasion_id: 'occ', beneficiary_name: 'Magizh' });
  const msg = occasionReminderMessage(r, 'Udhaya Kumar', 'VP Trust', 'en');
  assert.match(msg, /Vanakkam Udhaya Kumar/);
  assert.match(msg, /Magizh's Birthday is on 12 Dec 2026/);
});

test('Record donation from a reminder pre-fills sponsor, beneficiary, reason and links the reminder', () => {
  const c: DueContact = { ...contact('s1'), kind: 'regular', name: 'Udhaya Kumar' };
  const r = row('rem-1', 's1', '2026-12-12', {
    reason_key: 'birthday', reason_label: 'Birthday', occasion_id: 'occ', sponsor_id: 's1', monthly_sponsor_id: null,
    beneficiary_name: 'Magizh', beneficiary_member_id: 'fm1', beneficiary_relation: 'Daughter',
  });
  const p = donationPresetFor(r, c);
  assert.equal(p.sponsorName, 'Udhaya Kumar');
  assert.equal(p.inNameOf, 'Magizh');
  assert.equal(p.beneficiaryRelation, 'Daughter');
  assert.equal(p.reason, 'Birthday');
  assert.equal(p.reminderId, 'rem-1');
  assert.equal(p.category, 'Birthday');
  assert.equal(reasonTitle({ reason_key: 'amavasai', reason_label: 'Amavasai', occasion_id: null }).en.length > 0, true);
});

test('migration 00036: plans, unique reminders, generator, donation + moved-date triggers', () => {
  const sql = readFileSync('supabase/migrations/20261210130000_00036_sponsorship_plans_due_reminders.sql', 'utf8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS sponsorship_plans/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS due_reminders/);
  assert.match(sql, /UNIQUE \(owner_id, reason_key, beneficiary_key, due_date\)/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION generate_due_reminders\(p_from date, p_to date\)/);
  assert.match(sql, /ON CONFLICT[^;]*DO NOTHING/);
  assert.doesNotMatch(sql, /\|\| 'fixed_day'/);
  const cron = readFileSync('app/api/cron/generate-reminders/route.ts', 'utf8');
  assert.match(cron, /generate_due_reminders/);
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
  assert.ok(vercel.crons.some((c: { path: string; schedule: string }) => c.path === '/api/cron/generate-reminders' && c.schedule === '30 0 * * *'));
});

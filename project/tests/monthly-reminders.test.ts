import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  dueDateFor, dueLabel, lunarDaysWithSponsors, reminderMonthCounts, remindersDue, visibleFrom,
  type MonthlyReminderRow, type ReminderSponsor,
} from '@/lib/monthly-reminders';
import { observanceViews, type Observance } from '@/lib/observances';

const TODAY = '2026-12-08';
const LUNAR = { amavasai: ['2026-12-09', '2027-01-08'], pournami: ['2026-12-24', '2027-01-23'] };
const sp = (id: string, name: string, over: Partial<ReminderSponsor> = {}): ReminderSponsor => ({ id, name, phone: '9876543210', monthly_amount: 1000, payment_day: null, status: 'active', start_date: '2025-01-01', ...over });

test('due date: payment day (capped), start day, 1st, or the Star Calendar lunar date', () => {
  assert.equal(dueDateFor({ payment_day: 15, start_date: null }, '2026-12-01', LUNAR), '2026-12-15');
  assert.equal(dueDateFor({ payment_day: 31, start_date: null }, '2027-02-01', LUNAR), '2027-02-28');
  assert.equal(dueDateFor({ payment_day: null, start_date: '2025-03-20' }, '2026-12-01', LUNAR), '2026-12-20');
  assert.equal(dueDateFor({ payment_day: null, start_date: null }, '2026-12-01', LUNAR), '2026-12-01');
  assert.equal(dueDateFor({ payment_day: 5, start_date: null, reminder_recurrence: 'amavasai' }, '2026-12-01', LUNAR), '2026-12-09');
  assert.equal(dueDateFor({ payment_day: null, start_date: null, reminder_recurrence: 'pournami' }, '2027-01-01', LUNAR), '2027-01-23');
  assert.equal(dueDateFor({ payment_day: null, start_date: null, reminder_recurrence: 'pournami' }, '2027-05-01', LUNAR), null, 'no lunar date loaded → no reminder');
});

test('visible from: lunar N days before (default 2), day-of-month during the week before', () => {
  assert.equal(visibleFrom({ due_date: '2026-12-09', basis: 'amavasai' }), '2026-12-07');
  assert.equal(visibleFrom({ due_date: '2026-12-09', basis: 'amavasai' }, 4), '2026-12-05');
  assert.equal(visibleFrom({ due_date: '2026-12-15', basis: 'monthly' }), '2026-12-09');
});

test('Monthly Reminders Due panel: today / this week, pending only, active sponsors only', () => {
  const sponsors = [
    sp('a', 'Arun', { payment_day: 8 }), sp('b', 'Bala', { reminder_recurrence: 'amavasai' }), sp('c', 'Chitra', { payment_day: 12 }),
    sp('d', 'Devi', { payment_day: 8 }), sp('e', 'Ezhil', { payment_day: 8, status: 'paused' }), sp('f', 'Fathima', { reminder_recurrence: 'pournami' }),
    sp('g', 'Gopal', { payment_day: 6, phone: '12345' }), sp('h', 'Hari', { payment_day: 20 }),
  ];
  const r = (id: string, sid: string, due: string, basis: MonthlyReminderRow['basis'], status: MonthlyReminderRow['status'] = 'pending'): MonthlyReminderRow =>
    ({ id, monthly_sponsor_id: sid, year: 2026, month: 12, due_date: due, basis, status });
  const rows = [
    r('1', 'a', '2026-12-08', 'monthly'), r('2', 'b', '2026-12-09', 'amavasai'), r('3', 'c', '2026-12-12', 'monthly'),
    r('4', 'd', '2026-12-08', 'monthly', 'sent'), r('5', 'e', '2026-12-08', 'monthly'), r('6', 'f', '2026-12-24', 'pournami'),
    r('7', 'g', '2026-12-06', 'monthly'), r('8', 'h', '2026-12-20', 'monthly'), { ...r('9', 'a', '2026-11-08', 'monthly'), month: 11 },
  ];
  const due = remindersDue(rows, sponsors, TODAY);
  assert.deepEqual(due.today.map((d) => d.sponsor.name), ['Gopal', 'Arun'], 'overdue first; sent (Devi) and paused (Ezhil) left out');
  assert.equal(due.today[0].validPhone, false, 'invalid number flagged, not sent');
  assert.deepEqual(due.week.map((d) => d.sponsor.name), ['Bala', 'Chitra'], 'Amavasai tomorrow (2 days before) and day 12; Pournami 24th and day 20 not yet');
  assert.deepEqual(reminderMonthCounts(rows, '2026-12-01'), { pending: 7, sent: 1, donated: 0 });
});

test('due labels', () => {
  assert.equal(dueLabel('2026-12-08', TODAY), 'Due today');
  assert.equal(dueLabel('2026-12-09', TODAY), 'Tomorrow');
  assert.equal(dueLabel('2026-12-06', TODAY), 'Overdue · 2 days');
});

test('dashboard Amavasai / Pournami: dates at the top, linked monthly sponsors from N days before', () => {
  const obs = (id: string, date: string, key: Observance['event_key']): Observance => ({ id, date, event_key: key, event_en: key, event_ta: key, is_hidden: false, override_date: null, note: null, source: 'csv', created_at: '', updated_at: '' } as Observance);
  const events = observanceViews([obs('o1', '2026-12-09', 'amavasai'), obs('o2', '2026-12-11', 'pradosham'), obs('o3', '2026-12-24', 'pournami'), obs('o4', '2027-01-08', 'amavasai')], TODAY, '2027-01-31');
  const sponsors = [
    { ...sp('x', 'Kumar'), sponsor_events: [{ event_key: 'amavasai', amount: null, paksha: 'both' }] },
    { ...sp('y', 'Lakshmi'), reminder_recurrence: 'amavasai' },
    { ...sp('z', 'Mani'), sponsor_events: [{ event_key: 'pournami', amount: 500, paksha: 'both' }] },
    { ...sp('w', 'Nila', { status: 'stopped' }), reminder_recurrence: 'amavasai' },
  ];
  const days = lunarDaysWithSponsors(sponsors, events, TODAY);
  assert.deepEqual(days.map((d) => [d.event.on, d.event.event_key, d.inWindow, d.sponsors.map((s) => s.name)]), [
    ['2026-12-09', 'amavasai', true, ['Kumar', 'Lakshmi']],
    ['2026-12-24', 'pournami', false, ['Mani']],
    ['2027-01-08', 'amavasai', false, ['Kumar', 'Lakshmi']],
  ]);
});

test('migration 00034: one row per sponsor per month, generator, donation trigger, lunar days', () => {
  const sql = readFileSync('supabase/migrations/20261208140000_00034_monthly_reminders_due.sql', 'utf8');
  assert.match(sql, /UNIQUE \(monthly_sponsor_id, year, month\)/);
  assert.match(sql, /ON CONFLICT \(monthly_sponsor_id, year, month\) DO UPDATE/);
  assert.match(sql, /CHECK \(status IN \('pending', 'sent', 'donated'\)\)/);
  assert.match(sql, /lunar_reminder_days int NOT NULL DEFAULT 2/);
  assert.match(sql, /CREATE TRIGGER trg_mark_monthly_reminder_donated/);
  assert.match(sql, /reminder_recurrence text NOT NULL DEFAULT 'monthly'/);
  const cron = readFileSync('app/api/cron/reminders/route.ts', 'utf8');
  assert.match(cron, /generate_monthly_reminders/);
  const sender = readFileSync('lib/reminder-sender.ts', 'utf8');
  assert.match(sender, /TODO\(whatsapp-cloud-api\)/);
});

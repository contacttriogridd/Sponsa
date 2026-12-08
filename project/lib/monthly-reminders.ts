/**
 * Monthly Reminders Due: one reminder per monthly sponsor per month, created
 * automatically (database function generate_monthly_reminders, run by the
 * daily cron and on dashboard load). Status: pending → sent → donated
 * ("Donation Received", set when a donation is recorded that month).
 *
 * The due date is the sponsor's payment day, or — for sponsors who give on
 * Amavasai / Pournami — that month's date from the Star Calendar. Lunar
 * reminders show `lunar_reminder_days` before (default 2); day-of-month
 * reminders show during the week before. Pure, so it can be tested; the SQL
 * function mirrors dueDateFor().
 */

import { addDays } from '@/lib/star-days';
import { normalizePhone } from '@/lib/phone';
import type { ObservanceView } from '@/lib/observances';
import { isEligibleOn, matchesEvent, sponsorEventsOf } from '@/lib/event-wishes';

export const DEFAULT_LUNAR_REMINDER_DAYS = 2;
/** Day-of-month reminders appear this many days ahead ("this week"). */
export const WEEK_AHEAD_DAYS = 6;
/** Pending reminders stay on the panel this many days after the due date. */
export const OVERDUE_DAYS = 7;

export type ReminderRecurrence = 'monthly' | 'amavasai' | 'pournami';
export type ReminderStatus = 'pending' | 'sent' | 'donated';

export const RECURRENCE_OPTIONS: { value: ReminderRecurrence; en: string; ta: string; icon: string }[] = [
  { value: 'monthly', en: 'Monthly (day of month)', ta: 'மாதம் ஒரு நாள்', icon: '🗓️' },
  { value: 'amavasai', en: 'Amavasai', ta: 'அமாவாசை', icon: '🌑' },
  { value: 'pournami', en: 'Pournami', ta: 'பௌர்ணமி', icon: '🌕' },
];

export const REMINDER_STATUS_LABELS: Record<ReminderStatus, string> = {
  pending: 'Pending',
  sent: 'Sent',
  donated: 'Donation Received',
};

export function recurrenceOf(s: { reminder_recurrence?: string | null }): ReminderRecurrence {
  return s.reminder_recurrence === 'amavasai' || s.reminder_recurrence === 'pournami' ? s.reminder_recurrence : 'monthly';
}

export interface ReminderSponsor {
  id: string;
  name: string;
  phone: string | null;
  monthly_amount: number | null;
  payment_day: number | null;
  status: string;
  start_date: string | null;
  deleted_at?: string | null;
  sponsor_id?: string | null;
  reminder_recurrence?: string | null;
  sponsors?: { whatsapp?: string | null; phone?: string | null } | null;
}

export interface MonthlyReminderRow {
  id: string;
  monthly_sponsor_id: string;
  year: number;
  month: number;
  due_date: string;
  basis: ReminderRecurrence;
  status: ReminderStatus;
  channel?: string | null;
  sent_at?: string | null;
  sent_by_name?: string | null;
  send_count?: number;
  donated_at?: string | null;
}

/** "2026-12-01" for any date in December 2026. */
export const monthOf = (date: string) => `${date.slice(0, 7)}-01`;

/**
 * The due date in the month of `month` (YYYY-MM-01): the payment day (capped
 * at the month's last day; else the start date's day, else the 1st), or the
 * first Amavasai / Pournami in `lunarDates` for that month. Null when no
 * lunar date is loaded for the month.
 */
export function dueDateFor(
  s: Pick<ReminderSponsor, 'payment_day' | 'start_date' | 'reminder_recurrence'>,
  month: string,
  lunarDates: { amavasai: string[]; pournami: string[] },
): string | null {
  const rec = recurrenceOf(s);
  const ym = month.slice(0, 7);
  if (rec !== 'monthly') return [...lunarDates[rec]].sort().find((d) => d.startsWith(ym)) || null;
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const wanted = s.payment_day || (s.start_date ? Number(s.start_date.slice(8, 10)) : 1) || 1;
  return `${ym}-${String(Math.min(Math.max(wanted, 1), last)).padStart(2, '0')}`;
}

/** The first day the reminder shows on the panel. */
export function visibleFrom(row: Pick<MonthlyReminderRow, 'due_date' | 'basis'>, lunarDays: number = DEFAULT_LUNAR_REMINDER_DAYS): string {
  return addDays(row.due_date, -(row.basis === 'monthly' ? WEEK_AHEAD_DAYS : Math.max(0, lunarDays)));
}

export const reminderPhoneOf = (s: ReminderSponsor) => s.phone || s.sponsors?.whatsapp || s.sponsors?.phone || null;

export interface DueReminder<S extends ReminderSponsor = ReminderSponsor> {
  row: MonthlyReminderRow;
  sponsor: S;
  phone: string | null;
  validPhone: boolean;
  /** Due today or earlier (still pending). */
  today: boolean;
}

/**
 * The panel: pending reminders of active sponsors that are visible today —
 * "Today" (due today or overdue up to a week) and "This week" (coming up).
 * Sent and donated reminders are not shown again that month.
 */
export function remindersDue<S extends ReminderSponsor>(
  rows: MonthlyReminderRow[], sponsors: S[], today: string, lunarDays: number = DEFAULT_LUNAR_REMINDER_DAYS,
): { today: DueReminder<S>[]; week: DueReminder<S>[] } {
  const byId = new Map(sponsors.map((s) => [s.id, s]));
  const due: DueReminder<S>[] = [];
  for (const row of rows) {
    if (row.status !== 'pending') continue;
    const sponsor = byId.get(row.monthly_sponsor_id);
    if (!sponsor || sponsor.status !== 'active' || sponsor.deleted_at) continue;
    if (visibleFrom(row, lunarDays) > today || row.due_date < addDays(today, -OVERDUE_DAYS)) continue;
    const phone = reminderPhoneOf(sponsor);
    due.push({ row, sponsor, phone, validPhone: !!normalizePhone(phone), today: row.due_date <= today });
  }
  due.sort((a, b) => a.row.due_date.localeCompare(b.row.due_date) || a.sponsor.name.localeCompare(b.sponsor.name));
  return { today: due.filter((d) => d.today), week: due.filter((d) => !d.today) };
}

/** This month's totals for the panel footer. */
export function reminderMonthCounts(rows: MonthlyReminderRow[], month: string): Record<ReminderStatus, number> {
  const [y, m] = month.split('-').map(Number);
  const out: Record<ReminderStatus, number> = { pending: 0, sent: 0, donated: 0 };
  for (const r of rows) if (r.year === y && r.month === m) out[r.status]++;
  return out;
}

/** "Due today", "Overdue · 5 Dec", "Tomorrow", "In 3 days". */
export function dueLabel(dueDate: string, today: string): string {
  if (dueDate === today) return 'Due today';
  const days = Math.round((Date.parse(`${dueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  if (days < 0) return `Overdue · ${days === -1 ? 'yesterday' : `${-days} days`}`;
  return days === 1 ? 'Tomorrow' : `In ${days} days`;
}

// ---------------------------------------------------------------- dashboard Amavasai / Pournami section

export interface LunarDay<S> {
  event: ObservanceView;
  /** Monthly sponsors who give on this day (Monthly Event list or monthly reminder set to it). */
  sponsors: S[];
  /** Within the "days before" window: sponsors are shown and reminded. */
  inWindow: boolean;
  daysUntil: number;
}

type LunarSponsor = { id: string; name: string; status: string; start_date: string | null; monthly_amount: number | null; sponsor_events?: unknown; reminder_recurrence?: string | null; deleted_at?: string | null; family_of?: unknown };

/**
 * Upcoming Amavasai and Pournami dates (current and next month, from the Star
 * Calendar), each with the monthly sponsors linked to it. Sponsors show from
 * `lunarDays` before the date.
 */
export function lunarDaysWithSponsors<S extends LunarSponsor>(sponsors: S[], events: ObservanceView[], today: string, lunarDays: number = DEFAULT_LUNAR_REMINDER_DAYS): LunarDay<S>[] {
  return events
    .filter((e) => (e.event_key === 'amavasai' || e.event_key === 'pournami') && !e.is_hidden && e.on >= today)
    .sort((a, b) => a.on.localeCompare(b.on))
    .map((event) => {
      const daysUntil = Math.round((Date.parse(`${event.on}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
      const linked = sponsors
        .filter((s) => !s.deleted_at && isEligibleOn(s, event.on))
        .filter((s) => recurrenceOf(s) === event.event_key || sponsorEventsOf(s).some((x) => matchesEvent(x, event)))
        .sort((a, b) => a.name.localeCompare(b.name));
      return { event, sponsors: linked, inWindow: daysUntil <= Math.max(0, lunarDays), daysUntil };
    });
}

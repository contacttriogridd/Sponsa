/**
 * Reminders Due (dashboard): one reminder per sponsor + reason + beneficiary
 * + date, made automatically from sponsorship plans (day of month, Amavasai,
 * Pournami, Ekadashi, Pradosham, …) and regular sponsors' occasions
 * (birthdays, anniversaries, memorial days) by generate_due_reminders()
 * (migration 00036; 6:00 AM IST cron and on dashboard load).
 * Status: pending → sent → donated ("Donation Received"), or skipped.
 * Pure, so it can be tested; planDueDates() mirrors the SQL generator.
 */

import { addDays } from '@/lib/star-days';
import { normalizePhone } from '@/lib/phone';
import { DEFAULT_LUNAR_REMINDER_DAYS } from '@/lib/monthly-reminders';
import { fillKnown } from '@/lib/thank-you';

export type DueStatus = 'pending' | 'sent' | 'donated' | 'skipped';

export interface DueReminderRow {
  id: string;
  monthly_sponsor_id: string | null;
  sponsor_id: string | null;
  owner_id: string;
  plan_id?: string | null;
  occasion_id?: string | null;
  observance_id?: string | null;
  reason_key: string;
  reason_label: string | null;
  beneficiary_name?: string | null;
  beneficiary_member_id?: string | null;
  beneficiary_relation?: string | null;
  beneficiary_key?: string;
  due_date: string;
  amount?: number | null;
  status: DueStatus;
  sent_at?: string | null;
  sent_by_name?: string | null;
  send_count?: number;
  /** Migration 00038: the occasion's own "remind N days before", and the member's number when "send to member" is on. */
  lead_days?: number | null;
  recipient_phone?: string | null;
}

export const DUE_STATUS_LABELS: Record<DueStatus, string> = { pending: 'Pending', sent: 'Sent', donated: 'Received', skipped: 'Skipped' };

/** Who it goes to: a monthly sponsor or a regular sponsor. */
export interface DueContact {
  id: string;
  kind: 'monthly' | 'regular';
  name: string;
  phone: string | null;
  monthly_amount: number | null;
  payment_day: number | null;
  status: string;
  deleted_at?: string | null;
  sponsor_id?: string | null;
}

/** Days before the due date a reminder appears: day-of-month and occasions this week; special days N (Settings). */
export const WEEK_DAYS = 6;
export const OVERDUE_WINDOW = 14;

/** Last day of the month after `today`'s month. */
export function endOfNextMonth(today: string): string {
  const [y, m] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
}

/** Last day of `today`'s month. */
export function endOfMonth(today: string): string {
  const [y, m] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** The range generate_due_reminders() fills: two weeks back to the end of next month. */
export function generateWindow(today: string): { p_from: string; p_to: string } {
  return { p_from: addDays(today, -OVERDUE_WINDOW), p_to: endOfNextMonth(today) };
}

/** Today's date in India (YYYY-MM-DD), whatever the server clock. */
export function istToday(now = Date.now()): string {
  return new Date(now + 5.5 * 3600_000).toISOString().slice(0, 10);
}

export const isSpecialDay = (r: Pick<DueReminderRow, 'reason_key' | 'observance_id' | 'occasion_id'>) => !!r.observance_id || (r.reason_key !== 'fixed_day' && !r.occasion_id);

/** Settings → Lead days: days before the date a reminder shows, by reason (fixed_day, amavasai, birthday, …). */
export type LeadDays = Record<string, number>;

/** Days before: the type's own setting, else the special-day setting (lunarDays), else a week. 0–30. */
export function leadDaysFor(r: Pick<DueReminderRow, 'reason_key' | 'observance_id' | 'occasion_id'> & { lead_days?: number | null }, lunarDays = DEFAULT_LUNAR_REMINDER_DAYS, lead: LeadDays = {}): number {
  // The occasion's own setting wins over Settings → Reminders.
  const own = typeof r.lead_days === 'number' ? r.lead_days : lead[r.reason_key];
  const n = typeof own === 'number' && Number.isFinite(own) ? own : isSpecialDay(r) ? lunarDays : WEEK_DAYS;
  return Math.min(30, Math.max(0, Math.round(n)));
}

export function showFrom(r: Pick<DueReminderRow, 'due_date' | 'reason_key' | 'observance_id' | 'occasion_id'> & { lead_days?: number | null }, lunarDays = DEFAULT_LUNAR_REMINDER_DAYS, lead: LeadDays = {}): string {
  return addDays(r.due_date, -leadDaysFor(r, lunarDays, lead));
}

/** The unique key, as in the database: owner | reason | beneficiary | date. */
export function reminderKey(r: Pick<DueReminderRow, 'owner_id' | 'reason_key' | 'due_date'> & { beneficiary_key?: string | null }): string {
  return `${r.owner_id}|${r.reason_key}|${r.beneficiary_key || ''}|${r.due_date}`;
}

export interface DueItem<C extends DueContact = DueContact> {
  row: DueReminderRow;
  contact: C;
  phone: string | null;
  validPhone: boolean;
}

/**
 * The panel: pending reminders of active sponsors — Overdue (up to two weeks),
 * Today, This week. Sent, received and skipped ones are not shown again.
 */
export function groupDue<C extends DueContact>(rows: DueReminderRow[], contacts: C[], today: string, lunarDays = DEFAULT_LUNAR_REMINDER_DAYS, lead: LeadDays = {}) {
  const byId = new Map(contacts.map((c) => [c.id, c]));
  const items: DueItem<C>[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.status !== 'pending') continue;
    const key = reminderKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    const contact = byId.get(row.owner_id);
    if (!contact || contact.status !== 'active' || contact.deleted_at) continue;
    if (showFrom(row, lunarDays, lead) > today || row.due_date < addDays(today, -OVERDUE_WINDOW)) continue;
    // "Send to member": the member's own number; otherwise the family head's.
    const phone = row.recipient_phone?.trim() || contact.phone;
    items.push({ row, contact, phone, validPhone: !!normalizePhone(phone) });
  }
  items.sort((a, b) => a.row.due_date.localeCompare(b.row.due_date) || a.contact.name.localeCompare(b.contact.name));
  return {
    overdue: items.filter((i) => i.row.due_date < today),
    today: items.filter((i) => i.row.due_date === today),
    week: items.filter((i) => i.row.due_date > today),
  };
}

/** A monthly sponsor's day-of-month plan reminder (the only kind that shows as Overdue or goes in "Send all due"). */
export const isMonthlyPlanDue = (i: Pick<DueItem, 'row' | 'contact'>) => i.contact.kind === 'monthly' && i.row.reason_key === 'fixed_day';

/**
 * Dashboard sections: Overdue holds monthly sponsor plans only; occasion and
 * special-day reminders show in Today / This week. sendAll is exactly what
 * "Send all due (N)" sends: monthly plan reminders with a valid number.
 */
export function duePanelSections<C extends DueContact>(groups: { overdue: DueItem<C>[]; today: DueItem<C>[]; week: DueItem<C>[] }) {
  const overdue = groups.overdue.filter(isMonthlyPlanDue);
  const sendAll = [...overdue, ...groups.today, ...groups.week].filter((i) => isMonthlyPlanDue(i) && i.validPhone);
  return { overdue, today: groups.today, week: groups.week, sendAll };
}

export interface DuePanelOptions {
  /** Show the Overdue section (hidden on the dashboard, lib/dashboard-sections). */
  showOverdue: boolean;
  /** Show "Send all due (N)". */
  showSendAll: boolean;
  /** Monthly Sponsors page: only monthly sponsors' plan dues, in every section. */
  monthlyOnly: boolean;
}

/**
 * What one Reminders Due panel shows (16 Dec 2026, C4 / C9). Dashboard: no
 * Overdue and no Send all. Monthly Sponsors page: each monthly sponsor's
 * dues (overdue, today, this week).
 */
export function duePanelView<C extends DueContact>(groups: { overdue: DueItem<C>[]; today: DueItem<C>[]; week: DueItem<C>[] }, opts: DuePanelOptions) {
  const s = duePanelSections(groups);
  const keep = (list: DueItem<C>[]) => (opts.monthlyOnly ? list.filter(isMonthlyPlanDue) : list);
  return {
    overdue: opts.showOverdue ? keep(s.overdue) : [],
    today: keep(s.today),
    week: keep(s.week),
    sendAll: opts.showSendAll ? s.sendAll : [],
  };
}

// ---------------------------------------------------------------- generator mirror (tests)

export interface PlanLite {
  id: string;
  owner_id: string;
  plan_type: string;
  day_of_month: number | null;
  paksha?: 'both' | 'valarpirai' | 'theipirai';
  start_date?: string | null;
  end_date?: string | null;
  active: boolean;
}

/** Dates a plan is due between from and to: its day each month, or each matching Star Calendar date. */
export function planDueDates(plan: PlanLite, from: string, to: string, observances: { on: string; event_key: string; is_hidden?: boolean; paksha?: string | null }[]): string[] {
  if (!plan.active) return [];
  const ok = (d: string) => d >= from && d <= to && (!plan.start_date || d >= `${plan.start_date.slice(0, 7)}-01`) && (!plan.end_date || d <= plan.end_date);
  if (plan.plan_type === 'fixed_day') {
    const out: string[] = [];
    let [y, m] = from.split('-').map(Number);
    const [ty, tm] = to.split('-').map(Number);
    while (y < ty || (y === ty && m <= tm)) {
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const d = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(plan.day_of_month || 1, last)).padStart(2, '0')}`;
      if (ok(d)) out.push(d);
      if (++m > 12) { m = 1; y++; }
    }
    return out;
  }
  const startOk = (d: string) => !plan.start_date || d >= plan.start_date;
  return observances
    .filter((o) => o.event_key === plan.plan_type && !o.is_hidden && ok(o.on) && startOk(o.on))
    .filter((o) => !plan.paksha || plan.paksha === 'both' || !o.paksha || o.paksha === plan.paksha)
    .map((o) => o.on);
}

/** Generating twice never adds a second reminder for the same key. */
export function mergeGenerated(existing: Pick<DueReminderRow, 'owner_id' | 'reason_key' | 'due_date' | 'beneficiary_key'>[], fresh: Pick<DueReminderRow, 'owner_id' | 'reason_key' | 'due_date' | 'beneficiary_key'>[]) {
  const keys = new Set(existing.map(reminderKey));
  const added = fresh.filter((r) => { const k = reminderKey(r); if (keys.has(k)) return false; keys.add(k); return true; });
  return { added, total: existing.length + added.length };
}

// ---------------------------------------------------------------- message (occasions and special days)

export const DEFAULT_OCCASION_REMINDER_TA = `வணக்கம் {{sponsor_name}} அவர்களே 🙏

{{in_name_of}} அவர்களின் {{reason}} — {{occasion_date}}.
அன்றைய நாளில் அன்னதானம் வழங்க விரும்பினால் எங்களுக்குத் தெரிவிக்கவும்.

நன்றி,
{{organization_name}}`;

export const DEFAULT_OCCASION_REMINDER_EN = `Vanakkam {{sponsor_name}} 🙏

{{in_name_of}}'s {{reason}} is on {{occasion_date}}.
If you would like to sponsor annadhanam on that day, please let us know.

Thank you,
{{organization_name}}`;

export const DEFAULT_SPECIAL_DAY_REMINDER_TA = `வணக்கம் {{sponsor_name}} அவர்களே 🙏

{{occasion_date}} அன்று {{reason}}. உங்கள் அன்னதான நன்கொடையை நினைவூட்டுகிறோம்.

நன்றி,
{{organization_name}}`;

export const DEFAULT_SPECIAL_DAY_REMINDER_EN = `Vanakkam {{sponsor_name}} 🙏

{{reason}} is on {{occasion_date}}. A gentle reminder of your annadhanam sponsorship for the day.

Thank you,
{{organization_name}}`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLabel = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

/** Reminder text for an occasion or special day (the day-of-month reminder uses the Monthly Sponsorship Request text). */
export function occasionReminderMessage(
  row: Pick<DueReminderRow, 'reason_label' | 'reason_key' | 'beneficiary_name' | 'due_date' | 'occasion_id'>,
  sponsorName: string, orgName: string, lang: 'ta' | 'en', reasonTa?: string,
): string {
  const special = !row.occasion_id;
  const template = special
    ? (lang === 'ta' ? DEFAULT_SPECIAL_DAY_REMINDER_TA : DEFAULT_SPECIAL_DAY_REMINDER_EN)
    : (lang === 'ta' ? DEFAULT_OCCASION_REMINDER_TA : DEFAULT_OCCASION_REMINDER_EN);
  return fillKnown(template, {
    sponsor_name: sponsorName,
    in_name_of: row.beneficiary_name?.trim() || sponsorName,
    reason: (lang === 'ta' && reasonTa) || row.reason_label || row.reason_key,
    occasion_date: dayLabel(row.due_date),
    organization_name: orgName,
  });
}

/** Settings → Lead days as saved (jsonb), cleaned: whole numbers 0–30 only. */
export function leadDaysFrom(saved: unknown): LeadDays {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
  const out: LeadDays = {};
  for (const [k, v] of Object.entries(saved as Record<string, unknown>)) {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    if (/^[a-z_]+$/.test(k) && typeof n === 'number' && Number.isFinite(n)) out[k] = Math.min(30, Math.max(0, Math.round(n)));
  }
  return out;
}

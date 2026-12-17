/**
 * Monthly sponsors' money for one month: each sponsor's amount, whether they
 * have paid, the page totals (Monthly Collection / Collected / Pending), the
 * per-sponsor table and the dashboard's unpaid list. Pure, so it can be tested.
 *
 * Amount for a month: the sponsor's monthly amount; when that is empty, the
 * amounts on their event plan (Amavasai, Pournami, …) for each of those
 * events that falls in the month, from the calendar. With neither, the
 * amount is "not set": it is shown as "Amount not set" and counted
 * separately, never as ₹0.
 */

import { hasAmount } from '@/lib/amount';
import { donationMonth } from '@/lib/donations';
import { matchesEvent, sponsorEventsOf } from '@/lib/event-wishes';
import { paymentDueDate } from '@/lib/monthly-sponsors';
import type { ObservanceView } from '@/lib/observances';

export interface DueSponsor {
  id: string;
  name: string;
  phone: string | null;
  status: string;
  start_date: string | null;
  monthly_amount: number | null;
  payment_day: number | null;
  sponsor_events?: unknown;
  reminder_recurrence?: string | null;
  deleted_at?: string | null;
}

export type DueEvent = Pick<ObservanceView, 'event_key' | 'label' | 'on'>;
export type DuePayment = { monthly_sponsor_id: string; month: string; status: string; amount?: number | null };
export type DueDonation = { monthly_sponsor_id?: string | null; amount: number | string; donation_date: string; occasion_date?: string | null; received?: boolean | null; deleted_at?: string | null };

export type MonthStatus = 'paid' | 'partly_paid' | 'unpaid' | 'not_set';

export const MONTH_STATUS_LABELS: Record<MonthStatus, string> = {
  paid: 'Paid · செலுத்தப்பட்டது',
  partly_paid: 'Partly paid · பகுதி செலுத்தப்பட்டது',
  unpaid: 'Unpaid · செலுத்தவில்லை',
  not_set: 'Amount not set · தொகை குறிப்பிடப்படவில்லை',
};

/** Last day of the month (YYYY-MM-DD) of a YYYY-MM-01 month. */
export function monthEndOf(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

const inMonth = (date: string, month: string) => date.slice(0, 7) === month.slice(0, 7);

/** Active, not deleted, and started by the end of the month. */
export function isActiveInMonth(s: Pick<DueSponsor, 'status' | 'deleted_at' | 'start_date'>, month: string): boolean {
  return s.status === 'active' && !s.deleted_at && (!s.start_date || s.start_date <= monthEndOf(month));
}

/** The sponsor's amount for this month, or null when none is set (see the file comment). */
export function amountForMonth(s: DueSponsor, events: DueEvent[], month: string): number | null {
  if (hasAmount(s.monthly_amount)) return Number(s.monthly_amount);
  const priced = sponsorEventsOf(s).filter((e) => e.amount != null);
  let total = 0;
  let hits = 0;
  for (const entry of priced) {
    for (const ev of events) {
      if (inMonth(ev.on, month) && matchesEvent(entry, ev)) { total += entry.amount!; hits++; }
    }
  }
  return hits ? total : null;
}

/** Due date this month: the payment day, else the first of the sponsor's events in the month, else null. */
export function dueDateForMonth(s: DueSponsor, events: DueEvent[], month: string): string | null {
  if (s.payment_day) return paymentDueDate(s.payment_day, month);
  const own = sponsorEventsOf(s);
  const days = events
    .filter((ev) => inMonth(ev.on, month)
      && (s.reminder_recurrence === ev.event_key || own.some((entry) => matchesEvent(entry, ev))))
    .map((ev) => ev.on)
    .sort();
  return days[0] || null;
}

const counts = (d: DueDonation) => d.received !== false && !d.deleted_at && !!d.monthly_sponsor_id;

/** Received from this sponsor for the month (by the month each donation is for). */
export function receivedForMonth(id: string, donations: DueDonation[], month: string): number {
  return donations.filter((d) => counts(d) && d.monthly_sponsor_id === id && donationMonth(d) === month.slice(0, 7) + '-01')
    .reduce((a, d) => a + (Number(d.amount) || 0), 0);
}

/** Received from this sponsor in the calendar year of `month`. */
export function receivedInYear(id: string, donations: DueDonation[], month: string): number {
  const year = month.slice(0, 4);
  return donations.filter((d) => counts(d) && d.monthly_sponsor_id === id && donationMonth(d).slice(0, 4) === year)
    .reduce((a, d) => a + (Number(d.amount) || 0), 0);
}

/** Marked paid for the month (Mark paid), whatever the amount received. */
export function isMarkedPaid(id: string, payments: DuePayment[], month: string): boolean {
  const m = month.slice(0, 7) + '-01';
  return payments.some((p) => p.monthly_sponsor_id === id && p.month === m && p.status === 'paid');
}

export interface SponsorMonthRow<S extends DueSponsor = DueSponsor> {
  sponsor: S;
  amount: number | null;
  status: MonthStatus;
  dueDate: string | null;
  receivedThisMonth: number;
  receivedThisYear: number;
  /** This month's amount minus what was received for it (not below 0); 0 when marked paid; null when the amount is not set. */
  balanceDue: number | null;
}

/** One row per active monthly sponsor for the month, by name. */
export function sponsorMonthRows<S extends DueSponsor>(sponsors: S[], payments: DuePayment[], donations: DueDonation[], events: DueEvent[], month: string): SponsorMonthRow<S>[] {
  return sponsors
    .filter((s) => isActiveInMonth(s, month))
    .map((s) => {
      const amount = amountForMonth(s, events, month);
      const receivedThisMonth = receivedForMonth(s.id, donations, month);
      // Paid: marked paid, or received the full amount (any amount when none is set). Partly paid: less than the amount.
      const paid = isMarkedPaid(s.id, payments, month) || (receivedThisMonth > 0 && (amount == null || receivedThisMonth >= amount));
      const status: MonthStatus = paid ? 'paid' : amount == null ? 'not_set' : receivedThisMonth > 0 ? 'partly_paid' : 'unpaid';
      return {
        sponsor: s,
        amount,
        status,
        dueDate: dueDateForMonth(s, events, month),
        receivedThisMonth,
        receivedThisYear: receivedInYear(s.id, donations, month),
        balanceDue: amount == null ? null : paid ? 0 : Math.max(amount - receivedThisMonth, 0),
      };
    })
    .sort((a, b) => a.sponsor.name.localeCompare(b.sponsor.name));
}

/** Not paid for the month (unpaid, partly paid or amount not set), by due date then name. Monthly sponsors only. */
export function unpaidForMonth<S extends DueSponsor>(rows: SponsorMonthRow<S>[]): SponsorMonthRow<S>[] {
  return rows.filter((r) => r.status !== 'paid')
    .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || a.sponsor.name.localeCompare(b.sponsor.name));
}

export interface MonthlyCollection {
  activeCount: number;
  /** Sum of the amounts that are set; null when no active sponsor has one. */
  expected: number | null;
  /** Active sponsors whose amount is not set (counted separately, not as ₹0). */
  notSetCount: number;
  collected: number;
  /** Expected minus collected (not below 0); null when expected is not set. */
  pending: number | null;
}

/** Monthly Sponsors page totals. `collected` is every monthly donation for the month. */
export function monthlyCollection(sponsors: DueSponsor[], donations: DueDonation[], events: DueEvent[], month: string): MonthlyCollection {
  const active = sponsors.filter((s) => s.status === 'active' && !s.deleted_at);
  let expected = 0;
  let set = 0;
  for (const s of active) {
    if (!isActiveInMonth(s, month)) continue;
    const a = amountForMonth(s, events, month);
    if (a != null) { expected += a; set++; }
  }
  const notSetCount = active.filter((s) => isActiveInMonth(s, month) && amountForMonth(s, events, month) == null).length;
  const collected = donations.filter((d) => counts(d) && donationMonth(d) === month.slice(0, 7) + '-01').reduce((a, d) => a + (Number(d.amount) || 0), 0);
  return {
    activeCount: active.length,
    expected: set ? expected : null,
    notSetCount,
    collected,
    pending: set ? Math.max(expected - collected, 0) : null,
  };
}

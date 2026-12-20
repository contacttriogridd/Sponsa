/**
 * Sponsor NAMES on the Amavasai / Pournami / special-day cards (dashboard,
 * Star Calendar, Calendar), each with its status for that date:
 * Pending → Sent → Received. Pure, so it can be tested.
 *
 * Root cause of "Amavasai 7 Jan shows no sponsors / Pournami 23 Dec shows only
 * '2 sponsors'": the card listed only sponsors linked to the day through their
 * Monthly Event list or reminder setting, and dates outside the "days before"
 * window showed just a count. Now every active monthly sponsor is on every
 * Amavasai and Pournami (VP Trust's rule), other special days list the
 * sponsors whose plan includes them, and every card shows names.
 */

import { isEligibleOn, matchesEvent, sponsorEventsOf } from '@/lib/event-wishes';
import { isOptedIn, monthOverride, type OptInPlan } from '@/lib/opt-ins';
import type { ObservanceView } from '@/lib/observances';

export type DayStatus = 'pending' | 'sent' | 'received';

export const DAY_STATUS_META: Record<DayStatus, { label: string; ta: string; dot: string }> = {
  pending: { label: 'Pending', ta: 'நிலுவை', dot: 'bg-amber-500' },
  sent: { label: 'Sent', ta: 'அனுப்பப்பட்டது', dot: 'bg-sky-500' },
  received: { label: 'Received', ta: 'பெறப்பட்டது', dot: 'bg-emerald-500' },
};

/** How many names a card shows before "+N more". */
export const NAMES_SHOWN = 5;

export const isLunarKey = (key: string) => key === 'amavasai' || key === 'pournami';

type DaySponsor = {
  id: string;
  name: string;
  status: string;
  start_date: string | null;
  monthly_amount: number | null;
  deleted_at?: string | null;
  family_of?: unknown;
  sponsor_events?: unknown;
  reminder_recurrence?: string | null;
};

/**
 * Who gives on this day: the active monthly sponsors who opted in (20 Dec 2026,
 * C16: no longer every sponsor on Amavasai / Pournami). Opted in = ticked in
 * their Monthly Event list or reminder setting, unless a one-month change from
 * the card (`plans`, lib/opt-ins) says otherwise. Sorted by name.
 */
export function sponsorsForDay<S extends DaySponsor>(event: Pick<ObservanceView, 'event_key' | 'label' | 'on'>, sponsors: S[], plans: OptInPlan[] = []): S[] {
  return sponsors
    .filter((s) => !s.deleted_at && isEligibleOn(s, event.on))
    .filter((s) => (monthOverride(s.id, event.event_key, event.on, plans)
      ? isOptedIn(s, event.event_key, event.on, plans)
      : s.reminder_recurrence === event.event_key || sponsorEventsOf(s).some((x) => matchesEvent(x, event))))
    .sort((a, b) => a.name.localeCompare(b.name));
}

type ReminderLite = { owner_id: string; reason_key: string; due_date: string; status: string };
type DonationLite = { monthly_sponsor_id?: string | null; sponsor_id?: string | null; occasion_date?: string | null; donation_date: string; received?: boolean | null; reminder_id?: string | null };

/**
 * Status of one sponsor on one date: Received if a received donation is for
 * that date (or the reminder says so), Sent if the reminder was sent, else Pending.
 */
export function dayStatus(ownerId: string, date: string, reasonKey: string, reminders: ReminderLite[], donations: DonationLite[] = []): DayStatus {
  const own = reminders.filter((r) => r.owner_id === ownerId && r.due_date === date && (r.reason_key === reasonKey || !reasonKey));
  if (own.some((r) => r.status === 'donated')) return 'received';
  const gave = donations.some((d) => d.received !== false
    && (d.monthly_sponsor_id === ownerId || d.sponsor_id === ownerId)
    && (d.occasion_date || d.donation_date) === date);
  if (gave) return 'received';
  if (own.some((r) => r.status === 'sent')) return 'sent';
  return 'pending';
}

/** The first five names, then "+N more" (all of them when expanded). */
export function visibleNames<T>(list: T[], expanded: boolean, max = NAMES_SHOWN): { shown: T[]; more: number } {
  if (expanded || list.length <= max) return { shown: list, more: 0 };
  return { shown: list.slice(0, max), more: list.length - max };
}

/** Counts for a card or the top strip: total, and how many are Pending / Sent / Received. */
export function statusCounts(statuses: DayStatus[]): Record<DayStatus, number> & { total: number } {
  const out = { pending: 0, sent: 0, received: 0, total: statuses.length };
  for (const s of statuses) out[s]++;
  return out;
}

/** The generator's reason key for an occasion (migration 00036): its type key, else the type name as a_slug. */
export function occasionReasonKey(o: { occasion_type_key?: string | null; occasion_type: string }): string {
  return o.occasion_type_key?.trim() || o.occasion_type.replace(/[^A-Za-z]+/g, '_').toLowerCase();
}

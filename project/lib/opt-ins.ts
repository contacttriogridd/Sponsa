/**
 * Opt-ins (20 Dec 2026, C15 / C16): which monthly sponsors give on a star day
 * or on an observance (Amavasai, Pournami, …) in a month. Pure, so it can be tested.
 *
 * Standing opt-in (every month until changed):
 *  - an observance: ticked in the sponsor's Monthly Event list on the Add /
 *    Edit Monthly Sponsor form (or chosen as their Monthly reminder);
 *  - a star day: a sponsorship_plans row (plan_type 'star_day', source 'app',
 *    no end date), set by "Give on star day" on the form or from the card.
 * One month only: a sponsorship_plans row (source 'app') whose start and end
 * are that month's first and last day; active = opted in / out for the month.
 * The month row wins over the standing opt-in. No schema change: these are
 * ordinary plan rows, and the reminder generator already honours their dates.
 */

import { sponsorEventsOf } from '@/lib/event-wishes';

export const STAR_DAY_KEY = 'star_day';

export interface OptInPlan {
  id?: string;
  monthly_sponsor_id: string | null;
  plan_type: string;
  start_date: string | null;
  end_date: string | null;
  active: boolean;
  source: string;
}

type OptSponsor = { id: string; sponsor_events?: unknown; reminder_recurrence?: string | null };

/** First and last day (YYYY-MM-DD) of the month of a date. */
export function monthBounds(date: string): { start: string; end: string } {
  const [y, m] = date.slice(0, 7).split('-').map(Number);
  return { start: `${date.slice(0, 7)}-01`, end: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
}

/** The sponsor's one-month opt-in / opt-out row for this key and month, if any. */
export function monthOverride(sponsorId: string, key: string, date: string, plans: OptInPlan[]): OptInPlan | undefined {
  const { start, end } = monthBounds(date);
  return plans.find((p) => p.monthly_sponsor_id === sponsorId && p.plan_type === key && p.source === 'app' && p.start_date === start && p.end_date === end);
}

/** The standing star-day opt-in row (no end date), if any. */
export function standingStarRow(sponsorId: string, plans: OptInPlan[]): OptInPlan | undefined {
  return plans.find((p) => p.monthly_sponsor_id === sponsorId && p.plan_type === STAR_DAY_KEY && p.source === 'app' && p.end_date == null);
}

/** Opted in every month (until changed). */
export function standingOptIn(s: OptSponsor, key: string, plans: OptInPlan[] = []): boolean {
  if (key === STAR_DAY_KEY) return standingStarRow(s.id, plans)?.active === true;
  return s.reminder_recurrence === key || sponsorEventsOf(s).some((e) => e.event_key === key);
}

/** Opted in for the month of `date`: the month row if there is one, else the standing opt-in. */
export function isOptedIn(s: OptSponsor, key: string, date: string, plans: OptInPlan[] = []): boolean {
  const row = monthOverride(s.id, key, date, plans);
  return row ? row.active : standingOptIn(s, key, plans);
}

/** The sponsors opted in for `key` in the month of `date` (C15 / C16). */
export function optedIn<T extends OptSponsor>(sponsors: T[], key: string, date: string, plans: OptInPlan[] = []): T[] {
  return sponsors.filter((s) => isOptedIn(s, key, date, plans));
}

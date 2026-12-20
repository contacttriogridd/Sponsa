/**
 * "Sponsors who have not given" (20 Dec 2026, C13) for one month. A sponsor is
 * listed when they have NO donation in the month AND either
 *  - they are an active monthly sponsor whose month is not paid (the same
 *    calculation as Dues, lib/monthly-dues), or
 *  - they are a regular sponsor with one of their occasions (birthday,
 *    anniversary, memorial, …) falling in the month.
 * "A donation in the month": received, dated in the month or given for the
 * month, by the same donor (lib/donors — a linked monthly sponsor and regular
 * sponsor are one person, so they are listed once). Pure, so it can be tested.
 */

import { donationMonth } from '@/lib/donations';
import { countsAsGiven, donorKey, type DonorDonation, type MonthlyLinks } from '@/lib/donors';
import { monthEndOf, type DueSponsor, type SponsorMonthRow } from '@/lib/monthly-dues';
import { occasionEvent, occurrencesBetween, type Recurrence } from '@/lib/recurrence';

export interface NotGivenRow {
  kind: 'monthly' | 'regular';
  /** monthly_sponsors.id or sponsors.id. */
  id: string;
  name: string;
  phone: string | null;
  /** Expected amount for the month; null when none is set. */
  expected: number | null;
  /** The payment day or the occasion date in the month; null when there is none. */
  dueDate: string | null;
  /** Why they are expected this month, e.g. "Monthly sponsorship" or "Birthday — Priya". */
  reason: string;
  /** The occasion behind a regular sponsor's row (for the day's reminder message). */
  occasionId?: string;
}

export interface NotGivenSponsor {
  id: string;
  full_name: string;
  phone: string | null;
  whatsapp?: string | null;
  status?: string | null;
  deleted_at?: string | null;
  sponsorship_amount?: number | null;
}

export interface NotGivenOccasion {
  id: string;
  sponsor_id: string;
  occasion_type: string;
  person_name?: string | null;
  occasion_date: string | null;
  recurring_yearly: boolean;
  active?: boolean | null;
  recurrence?: Recurrence | null;
  weekdays?: number[] | null;
  day_of_month?: number | null;
  start_date?: string | null;
  end_date?: string | null;
  yearly_dates?: Record<string, string> | null;
}

const ym = (month: string) => month.slice(0, 7);

/** Donors (lib/donors keys) with a received donation dated in the month or given for the month. */
export function donorsWhoGave(donations: DonorDonation[], month: string, links: MonthlyLinks = new Map()): Set<string> {
  const keys = new Set<string>();
  for (const d of donations) {
    if (!countsAsGiven(d)) continue;
    if (d.donation_date.slice(0, 7) !== ym(month) && donationMonth(d).slice(0, 7) !== ym(month)) continue;
    const k = donorKey(d, links);
    if (k) keys.add(k);
  }
  return keys;
}

/** The dates an occasion falls on in the month (none when it has no date — C19 "date not set"). */
export function occasionDatesInMonth(o: NotGivenOccasion, month: string): string[] {
  if (o.active === false) return [];
  const from = `${ym(month)}-01`;
  const to = monthEndOf(from);
  const yearly = Object.values(o.yearly_dates || {}).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  if (yearly.length) return yearly.filter((d) => d >= from && d <= to).sort();
  if (!o.occasion_date) return [];
  return occurrencesBetween(occasionEvent({ ...o, yearly_dates: null }, from), from, to);
}

const monthlyKey = (id: string, links: MonthlyLinks) => (links.get(id) ? `s:${links.get(id)}` : `m:${id}`);

export function notGivenForMonth<S extends DueSponsor>(input: {
  month: string;
  /** sponsorMonthRows(...) for the month (lib/monthly-dues). */
  monthlyRows: SponsorMonthRow<S>[];
  sponsors: NotGivenSponsor[];
  occasions: NotGivenOccasion[];
  /** Every donation that might fall in the month (any donor). */
  donations: DonorDonation[];
  links?: MonthlyLinks;
}): NotGivenRow[] {
  const { month, monthlyRows, sponsors, occasions, donations } = input;
  const links = input.links || new Map<string, string>();
  const gave = donorsWhoGave(donations, month, links);
  const out: NotGivenRow[] = [];
  const listed = new Set<string>();

  // Monthly sponsors: month not paid, nothing received for it, and no other donation from them this month.
  for (const r of monthlyRows) {
    const key = monthlyKey(r.sponsor.id, links);
    if (r.status === 'paid' || r.status === 'partly_paid' || r.receivedThisMonth > 0 || gave.has(key) || listed.has(key)) continue;
    listed.add(key);
    out.push({ kind: 'monthly', id: r.sponsor.id, name: r.sponsor.name, phone: r.sponsor.phone, expected: r.amount, dueDate: r.dueDate, reason: 'Monthly sponsorship · மாதாந்திர நன்கொடை' });
  }

  // Regular sponsors: an occasion in the month and no donation from them this month.
  const byId = new Map(sponsors.filter((s) => (s.status || 'active') === 'active' && !s.deleted_at).map((s) => [s.id, s]));
  const hits = new Map<string, { date: string; reasons: string[]; occasionId: string }>();
  for (const o of occasions) {
    const s = byId.get(o.sponsor_id);
    if (!s) continue;
    const dates = occasionDatesInMonth(o, month);
    if (!dates.length) continue;
    const label = o.person_name && o.person_name.trim() && o.person_name.trim() !== s.full_name.trim() ? `${o.occasion_type} — ${o.person_name.trim()}` : o.occasion_type;
    const h = hits.get(s.id);
    if (!h) hits.set(s.id, { date: dates[0], reasons: [label], occasionId: o.id });
    else {
      if (!h.reasons.includes(label)) h.reasons.push(label);
      if (dates[0] < h.date) { h.date = dates[0]; h.occasionId = o.id; }
    }
  }
  for (const [id, h] of Array.from(hits.entries())) {
    const key = `s:${id}`;
    if (gave.has(key) || listed.has(key)) continue;
    listed.add(key);
    const s = byId.get(id)!;
    out.push({ kind: 'regular', id, name: s.full_name, phone: s.whatsapp || s.phone, expected: s.sponsorship_amount != null && Number(s.sponsorship_amount) > 0 ? Number(s.sponsorship_amount) : null, dueDate: h.date, reason: h.reasons.join(', '), occasionId: h.occasionId });
  }

  return out.sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || a.name.localeCompare(b.name));
}

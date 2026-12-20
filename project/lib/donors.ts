/**
 * Donors (20 Dec 2026, C22 / C23). A donation is given by one donor: the
 * sponsor record it is saved under (a monthly sponsor linked to a regular
 * sponsor is the same person), or the walk-in name. Who it is for (self, a
 * family member, the whole family, another name) is a separate field, so a
 * donor who gives for his own, his child's, his wife's and his parents'
 * birthdays is ONE donor with several donations. Pure, so it can be tested.
 */

import { beneficiaryLabel, reasonLabel } from '@/lib/donation-purpose';
import type { PurposeFields } from '@/lib/donation-purpose';

export interface DonorDonation extends PurposeFields {
  sponsor_id?: string | null;
  monthly_sponsor_id?: string | null;
  sponsor_name?: string | null;
  sponsor_type?: string | null;
  amount?: number | string | null;
  donation_date: string;
  occasion_date?: string | null;
  occasion_name?: string | null;
  type?: string | null;
  received?: boolean | null;
  deleted_at?: string | null;
  sponsors?: { full_name?: string | null } | null;
  monthly_sponsors?: { name?: string | null } | null;
}

/** monthly_sponsors.id → sponsors.id for monthly sponsors linked to a regular sponsor. */
export type MonthlyLinks = Map<string, string>;

export function monthlyLinksOf(rows: { id: string; sponsor_id?: string | null }[]): MonthlyLinks {
  return new Map(rows.filter((r) => r.sponsor_id).map((r) => [r.id, r.sponsor_id as string]));
}

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * One key per donor: the regular sponsor (also for a linked monthly sponsor's
 * donations), else the monthly sponsor, else the walk-in name. Null when unknown.
 */
export function donorKey(d: DonorDonation, links: MonthlyLinks = new Map()): string | null {
  if (d.sponsor_id) return `s:${d.sponsor_id}`;
  if (d.monthly_sponsor_id) {
    const linked = links.get(d.monthly_sponsor_id);
    return linked ? `s:${linked}` : `m:${d.monthly_sponsor_id}`;
  }
  const name = (d.sponsor_name || '').trim();
  return name ? `n:${norm(name)}` : null;
}

/** Received (not pledged) and not deleted. */
export const countsAsGiven = (d: DonorDonation) => d.received !== false && !d.deleted_at;

/** Donations and distinct donors in a list (e.g. one period). Every donation counts; each donor once. */
export function donorStats(list: DonorDonation[], links: MonthlyLinks = new Map()): { donations: number; donors: number } {
  const given = list.filter(countsAsGiven);
  const keys = new Set(given.map((d) => donorKey(d, links)).filter(Boolean));
  return { donations: given.length, donors: keys.size };
}

/** Total per regular sponsor id, including their linked monthly sponsor's donations (and per monthly id for unlinked ones). */
export function totalsByDonor(list: DonorDonation[], links: MonthlyLinks = new Map()): Map<string, number> {
  const out = new Map<string, number>();
  for (const d of list) {
    if (!countsAsGiven(d)) continue;
    const key = donorKey(d, links);
    if (!key || key.startsWith('n:')) continue;
    const id = key.slice(2);
    out.set(id, (out.get(id) || 0) + (Number(d.amount) || 0));
  }
  return out;
}

/** The sponsor record's name. */
export const sponsorNameOf = (d: DonorDonation) => d.sponsors?.full_name || d.monthly_sponsors?.name || d.sponsor_name || 'Anonymous';

/**
 * Donor and "For" as shown and exported (C23): the donor is the person who
 * gave (the sponsor record's name); "For" is "Self" when he gave for
 * himself, else the family member / whole family / other name with the relation.
 */
export function donorAndFor(d: DonorDonation): { sponsor: string; donor: string; forLabel: string; event: string; eventDate: string | null } {
  const sponsor = sponsorNameOf(d);
  const donor = d.sponsor_type === 'walkin' ? (d.sponsor_name || '').trim() || sponsor : sponsor;
  const forLabel = beneficiaryLabel(d) || 'Self';
  const reason = reasonLabel(d);
  const event = [reason, (d.occasion_name || '').trim()].filter((x, i, all) => x && all.indexOf(x) === i).join(' — ');
  return { sponsor, donor, forLabel, event, eventDate: d.occasion_date || null };
}

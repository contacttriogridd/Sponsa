/**
 * Sponsor totals: every sponsor record counts once. Regular sponsors (sponsors
 * table) plus monthly sponsors that are not linked to a regular sponsor (a
 * linked one is the same person, so it is not counted twice). Family members
 * are shown under their sponsor and are never counted on their own. Pure.
 */

export type SponsorStatusFilter = 'active' | 'archived' | 'all';

export interface CountSponsor { id: string; status?: string | null }
export interface CountMonthly { id: string; status?: string | null; sponsor_id?: string | null; deleted_at?: string | null }

const regularMatches = (s: CountSponsor, f: SponsorStatusFilter) => f === 'all' || (f === 'active' ? (s.status || 'active') === 'active' : s.status === 'archived');
const monthlyMatches = (m: CountMonthly, f: SponsorStatusFilter) => f === 'all' || (f === 'active' ? (m.status || 'active') === 'active' : (m.status || 'active') !== 'active');

/**
 * Monthly sponsors with no regular sponsor record, not deleted, matching the filter.
 * `listed`: the ids of every sponsor still in the Sponsors list (any status). A link to a
 * sponsor not in it (deleted, or moved to Monthly Sponsors, 26 Dec 2026) does not count,
 * so a person moved to Monthly is still counted once.
 */
export function unlinkedMonthly<M extends CountMonthly>(monthly: M[], filter: SponsorStatusFilter = 'active', listed?: Set<string>): M[] {
  return monthly.filter((m) => (!m.sponsor_id || (listed ? !listed.has(m.sponsor_id) : false)) && !m.deleted_at && monthlyMatches(m, filter));
}

/** Total sponsors for a status filter: regular sponsor records + unlinked monthly sponsors. */
export function sponsorTotal(sponsors: CountSponsor[], monthly: CountMonthly[], filter: SponsorStatusFilter = 'active', listed?: Set<string>): number {
  return sponsors.filter((s) => regularMatches(s, filter)).length + unlinkedMonthly(monthly, filter, listed).length;
}

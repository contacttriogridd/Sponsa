/**
 * Sponsor count reconciliation (20 Dec 2026, C21). The client expects more
 * than 147 sponsors; this explains the number instead of guessing: sponsor
 * records, monthly-sponsor records (linked to a sponsor record or on their
 * own), distinct people (the same phone number or, without one, the same
 * name is one person), family members, distinct donors, and the records that
 * look like duplicates or a missing link. Read-only and pure, so it can be tested.
 */

import { donorStats, monthlyLinksOf, type DonorDonation } from '@/lib/donors';

export interface ReconSponsor { id: string; full_name: string; phone?: string | null; whatsapp?: string | null; status?: string | null; deleted_at?: string | null }
export interface ReconMonthly { id: string; name: string; phone?: string | null; sponsor_id?: string | null; status?: string | null; deleted_at?: string | null }

export interface ReconPerson { kind: 'sponsor' | 'monthly'; id: string; name: string; phone: string | null }

export interface Reconciliation {
  sponsorRecords: number;
  sponsorActive: number;
  monthlyRecords: number;
  monthlyActive: number;
  /** Monthly sponsors linked to a sponsor record (the same person, counted once). */
  linkedPairs: number;
  /** Monthly sponsors with no sponsor record. */
  monthlyOnly: number;
  /** Sponsor records + monthly-only records. */
  peopleRecords: number;
  /** peopleRecords with duplicates (same phone, else same name) counted once. */
  distinctPeople: number;
  familyMembers: number;
  monthlyFamilyMembers: number;
  /** Distinct donors and donations, all time (received, not deleted). */
  distinctDonors: number;
  donations: number;
  /** Groups of records that look like the same person (same phone, or same name with no phone). */
  duplicates: ReconPerson[][];
  /** Monthly-only records whose phone or name matches a sponsor record: probably a missing link. */
  missingLinks: { monthly: ReconPerson; sponsor: ReconPerson }[];
}

const digits = (p?: string | null) => (p || '').replace(/\D/g, '').slice(-10);
const nameKey = (n: string) => n.trim().replace(/\s+/g, ' ').toLowerCase();
/** One key per person: the last 10 digits of the phone, else the name. */
export const personKey = (p: Pick<ReconPerson, 'name' | 'phone'>) => (digits(p.phone).length === 10 ? `p:${digits(p.phone)}` : `n:${nameKey(p.name)}`);

export function reconcile(input: {
  sponsors: ReconSponsor[];
  monthly: ReconMonthly[];
  familyMembers?: number;
  monthlyFamilyMembers?: number;
  donations?: DonorDonation[];
}): Reconciliation {
  const sponsors = input.sponsors.filter((s) => !s.deleted_at);
  const monthly = input.monthly.filter((m) => !m.deleted_at);
  const sponsorIds = new Set(sponsors.map((s) => s.id));
  const linked = monthly.filter((m) => m.sponsor_id && sponsorIds.has(m.sponsor_id));
  const only = monthly.filter((m) => !m.sponsor_id || !sponsorIds.has(m.sponsor_id));

  const people: ReconPerson[] = [
    ...sponsors.map((s) => ({ kind: 'sponsor' as const, id: s.id, name: s.full_name, phone: s.whatsapp || s.phone || null })),
    ...only.map((m) => ({ kind: 'monthly' as const, id: m.id, name: m.name, phone: m.phone || null })),
  ];
  const groups = new Map<string, ReconPerson[]>();
  for (const p of people) {
    const k = personKey(p);
    groups.set(k, [...(groups.get(k) || []), p]);
  }
  const duplicates = Array.from(groups.values()).filter((g) => g.length > 1);

  const byPhone = new Map<string, ReconPerson>();
  const byName = new Map<string, ReconPerson>();
  for (const p of people.filter((x) => x.kind === 'sponsor')) {
    if (digits(p.phone).length === 10) byPhone.set(digits(p.phone), p);
    byName.set(nameKey(p.name), p);
  }
  const missingLinks = people.filter((p) => p.kind === 'monthly')
    .map((m) => ({ monthly: m, sponsor: (digits(m.phone).length === 10 && byPhone.get(digits(m.phone))) || byName.get(nameKey(m.name)) }))
    .filter((x): x is { monthly: ReconPerson; sponsor: ReconPerson } => !!x.sponsor);

  const stats = donorStats(input.donations || [], monthlyLinksOf(monthly));
  return {
    sponsorRecords: sponsors.length,
    sponsorActive: sponsors.filter((s) => (s.status || 'active') === 'active').length,
    monthlyRecords: monthly.length,
    monthlyActive: monthly.filter((m) => (m.status || 'active') === 'active').length,
    linkedPairs: linked.length,
    monthlyOnly: only.length,
    peopleRecords: people.length,
    distinctPeople: groups.size,
    familyMembers: input.familyMembers || 0,
    monthlyFamilyMembers: input.monthlyFamilyMembers || 0,
    distinctDonors: stats.donors,
    donations: stats.donations,
    duplicates,
    missingLinks,
  };
}

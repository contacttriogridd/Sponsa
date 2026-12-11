/**
 * Global search (header box → /search): sponsors, monthly sponsors, family
 * members and donations by name, phone (any format), email, receipt or
 * transaction number. Pure, so it can be tested.
 */
import { matchesSponsorSearch } from '@/lib/monthly-sponsors';

export type SearchKind = 'sponsor' | 'monthly' | 'family' | 'donation';

export interface SearchHit {
  kind: SearchKind;
  id: string;
  title: string;
  subtitle: string;
  /** Sponsor to open: regular or monthly. */
  open: { kind: 'regular' | 'monthly'; id: string } | null;
}

export const SEARCH_KIND_LABELS: Record<SearchKind, string> = {
  sponsor: 'Sponsors', monthly: 'Monthly sponsors', family: 'Family members', donation: 'Donations',
};

type Sponsor = { id: string; full_name: string; preferred_name?: string | null; phone?: string | null; whatsapp?: string | null; alternate_phone?: string | null; email?: string | null; city?: string | null; status?: string | null };
type Monthly = { id: string; name: string; phone?: string | null; alternate_phone?: string | null; email?: string | null; status?: string | null; deleted_at?: string | null };
type Family = { id: string; name?: string | null; full_name?: string | null; relationship?: string | null; phone?: string | null; sponsor_id?: string | null; monthly_sponsor_id?: string | null };
type Donation = { id: string; amount: number | string; donation_date: string; receipt_number?: string | null; transaction_id?: string | null; in_name_of?: string | null; occasion_name?: string | null; sponsor_id?: string | null; monthly_sponsor_id?: string | null; sponsor_name?: string | null };

export interface SearchData { sponsors: Sponsor[]; monthly: Monthly[]; family: Family[]; donations: Donation[] }

const LIMIT = 20;

export function globalSearch(query: string, d: SearchData): SearchHit[] {
  const q = query.trim();
  if (q.length < 2) return [];
  const lower = q.toLowerCase();
  const sponsorName = new Map(d.sponsors.map((s) => [s.id, s.preferred_name?.trim() || s.full_name]));
  const monthlyName = new Map(d.monthly.map((m) => [m.id, m.name]));
  const hits: SearchHit[] = [];

  hits.push(...d.sponsors
    .filter((s) => matchesSponsorSearch(q, [s.full_name, s.preferred_name, s.email, s.city], [s.phone, s.whatsapp, s.alternate_phone]))
    .slice(0, LIMIT)
    .map((s) => ({ kind: 'sponsor' as const, id: s.id, title: s.preferred_name?.trim() || s.full_name, subtitle: [s.phone || s.whatsapp, s.city, s.status !== 'active' ? s.status : null].filter(Boolean).join(' · '), open: { kind: 'regular' as const, id: s.id } })));

  hits.push(...d.monthly
    .filter((m) => !m.deleted_at && matchesSponsorSearch(q, [m.name, m.email], [m.phone, m.alternate_phone]))
    .slice(0, LIMIT)
    .map((m) => ({ kind: 'monthly' as const, id: m.id, title: m.name, subtitle: [m.phone, m.status !== 'active' ? m.status : null].filter(Boolean).join(' · '), open: { kind: 'monthly' as const, id: m.id } })));

  hits.push(...d.family
    .filter((f) => matchesSponsorSearch(q, [f.name, f.full_name], [f.phone]))
    .filter((f) => (f.sponsor_id && sponsorName.has(f.sponsor_id)) || (f.monthly_sponsor_id && monthlyName.has(f.monthly_sponsor_id)))
    .slice(0, LIMIT)
    .map((f) => {
      const owner = f.monthly_sponsor_id ? monthlyName.get(f.monthly_sponsor_id) : sponsorName.get(f.sponsor_id!);
      return {
        kind: 'family' as const, id: f.id, title: f.name || f.full_name || '',
        subtitle: `${f.relationship ? `${f.relationship} of ` : 'Family of '}${owner}`,
        open: f.monthly_sponsor_id ? { kind: 'monthly' as const, id: f.monthly_sponsor_id } : { kind: 'regular' as const, id: f.sponsor_id! },
      };
    }));

  hits.push(...d.donations
    .filter((x) => [x.receipt_number, x.transaction_id, x.in_name_of, x.occasion_name, x.sponsor_name].some((v) => v?.toLowerCase().includes(lower))
      || (x.sponsor_id && sponsorName.get(x.sponsor_id)?.toLowerCase().includes(lower))
      || (x.monthly_sponsor_id && monthlyName.get(x.monthly_sponsor_id)?.toLowerCase().includes(lower)))
    .sort((a, b) => b.donation_date.localeCompare(a.donation_date))
    .slice(0, LIMIT)
    .map((x) => {
      const who = (x.monthly_sponsor_id && monthlyName.get(x.monthly_sponsor_id)) || (x.sponsor_id && sponsorName.get(x.sponsor_id)) || x.sponsor_name || 'Walk-in';
      return {
        kind: 'donation' as const, id: x.id, title: `₹${Number(x.amount).toLocaleString('en-IN')} — ${who}`,
        subtitle: [x.donation_date, x.in_name_of ? `for ${x.in_name_of}` : null, x.receipt_number ? `Receipt ${x.receipt_number}` : null].filter(Boolean).join(' · '),
        open: x.monthly_sponsor_id ? { kind: 'monthly' as const, id: x.monthly_sponsor_id } : x.sponsor_id ? { kind: 'regular' as const, id: x.sponsor_id } : null,
      };
    }));

  return hits;
}

'use client';

import { useState } from 'react';
import { RefreshCw, Scale } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase/client';
import { selectAll } from '@/lib/select-all';
import { reconcile, type ReconMonthly, type ReconPerson, type ReconSponsor, type Reconciliation } from '@/lib/reconcile';
import type { DonorDonation } from '@/lib/donors';
import { displayPhone } from '@/lib/phone';

async function countRows(table: string): Promise<number> {
  const live = await supabase.from(table).select('id', { count: 'exact', head: true }).is('deleted_at', null);
  if (!live.error) return live.count || 0;
  const all = await supabase.from(table).select('id', { count: 'exact', head: true }); // before migration 00038
  return all.count || 0;
}

const who = (p: ReconPerson) => `${p.name}${p.phone ? ` (${displayPhone(p.phone)})` : ''} · ${p.kind === 'sponsor' ? 'sponsor record' : 'monthly only'}`;

/**
 * Reports → Sponsor count check (20 Dec 2026, C21), admin only. Read-only:
 * counts every kind of record so the sponsor total can be explained, and lists
 * records that look like duplicates or a missing monthly ↔ sponsor link.
 */
export function ReconciliationCard() {
  const [r, setR] = useState<Reconciliation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run() {
    setBusy(true); setError('');
    try {
      const [s, m, d, fam, mfam] = await Promise.all([
        selectAll((from, to) => supabase.from('sponsors').select('*').is('deleted_at', null).order('id').range(from, to)),
        selectAll((from, to) => supabase.from('monthly_sponsors').select('*').order('id').range(from, to)),
        selectAll((from, to) => supabase.from('donations').select('*').order('id').range(from, to)),
        countRows('family_members'),
        countRows('monthly_family_members'),
      ]);
      if (s.error || d.error) throw new Error('load');
      setR(reconcile({
        sponsors: s.data as ReconSponsor[], monthly: (m.error ? [] : m.data) as ReconMonthly[],
        donations: d.data as DonorDonation[], familyMembers: fam, monthlyFamilyMembers: mfam,
      }));
    } catch {
      setError('Unable to load the counts. Please try again.');
    }
    setBusy(false);
  }

  const rows: [string, number | string][] = r ? [
    ['Sponsor records · ஆதரவாளர் பதிவுகள்', `${r.sponsorRecords} (${r.sponsorActive} active)`],
    ['Monthly sponsor records · மாதாந்திர பதிவுகள்', `${r.monthlyRecords} (${r.monthlyActive} active)`],
    ['— linked to a sponsor record (same person)', r.linkedPairs],
    ['— monthly only (no sponsor record)', r.monthlyOnly],
    ['Sponsor records + monthly only', r.peopleRecords],
    ['Distinct people (same phone, else same name, counted once) · தனிநபர்கள்', r.distinctPeople],
    ['Gap (records that look like the same person)', r.peopleRecords - r.distinctPeople],
    ['Family members (sponsors) · குடும்ப உறுப்பினர்கள்', r.familyMembers],
    ['Family members (monthly sponsors)', r.monthlyFamilyMembers],
    ['Distinct donors, all time · நன்கொடையாளர்கள்', r.distinctDonors],
    ['Donations, all time', r.donations],
  ] : [];

  return (
    <Card className="p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold flex items-center gap-2"><Scale className="h-4 w-4" />Sponsor count check · எண்ணிக்கை சரிபார்ப்பு</h2>
          <p className="text-sm text-muted-foreground mt-0.5 break-words">Explains the sponsor total: every kind of record, distinct people, and records that look duplicated or unlinked. Read-only — nothing is changed.</p>
        </div>
        <Button variant="outline" size="sm" onClick={run} disabled={busy}><RefreshCw className={`h-4 w-4 mr-1.5 ${busy ? 'animate-spin' : ''}`} />{r ? 'Run again' : 'Run check'}</Button>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {r && (
        <>
          <div className="divide-y divide-border rounded-xl border border-border text-sm">
            {rows.map(([label, value]) => (
              <div key={label} className="flex items-start justify-between gap-3 px-3 py-2">
                <span className="min-w-0 break-words">{label}</span><span className="tabular-nums font-medium shrink-0">{value}</span>
              </div>
            ))}
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">Possible duplicates ({r.duplicates.length})</summary>
            <ul className="mt-2 space-y-1.5">
              {r.duplicates.map((g, i) => <li key={i} className="rounded-lg border border-border p-2 break-words">{g.map(who).join(' ↔ ')}</li>)}
              {r.duplicates.length === 0 && <li className="text-muted-foreground">None found.</li>}
            </ul>
          </details>
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">Monthly sponsors that may be missing their link ({r.missingLinks.length})</summary>
            <ul className="mt-2 space-y-1.5">
              {r.missingLinks.map((x) => <li key={x.monthly.id} className="rounded-lg border border-border p-2 break-words">{who(x.monthly)} → matches {who(x.sponsor)}</li>)}
              {r.missingLinks.length === 0 && <li className="text-muted-foreground">None found.</li>}
            </ul>
          </details>
        </>
      )}
    </Card>
  );
}

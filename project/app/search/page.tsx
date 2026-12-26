'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Search } from 'lucide-react';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { supabase } from '@/lib/supabase/client';
import { globalSearch, SEARCH_KIND_LABELS, type SearchData, type SearchHit, type SearchKind } from '@/lib/global-search';
import { openMonthlySponsorDrawer, openSponsorDrawer } from '@/lib/drawer-store';

const KINDS: SearchKind[] = ['sponsor', 'monthly', 'family', 'donation'];

function SearchScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const [q, setQ] = useState(params.get('q') || '');
  const [data, setData] = useState<SearchData | null>(null);

  useEffect(() => {
    (async () => {
      const [s, m, f, mf, d] = await Promise.all([
        supabase.from('sponsors').select('id, full_name, preferred_name, phone, whatsapp, email, city, status').is('deleted_at', null),
        supabase.from('monthly_sponsors').select('*'),
        supabase.from('family_members').select('id, full_name, relationship, phone, sponsor_id'),
        supabase.from('monthly_family_members').select('id, name, relationship, monthly_sponsor_id'),
        supabase.from('donations').select('id, amount, donation_date, receipt_number, transaction_id, in_name_of, occasion_name, sponsor_id, monthly_sponsor_id, sponsor_name'),
      ]);
      setData({
        sponsors: (s.data || []) as SearchData['sponsors'],
        monthly: (m.data || []) as SearchData['monthly'],
        family: [...((f.data || []) as SearchData['family']), ...((mf.error ? [] : mf.data || []) as SearchData['family'])],
        donations: (d.data || []) as SearchData['donations'],
      });
    })();
  }, []);

  // Keep the address in step so Back returns to the same search.
  useEffect(() => {
    const t = setTimeout(() => router.replace(q.trim() ? `/search?q=${encodeURIComponent(q.trim())}` : '/search'), 300);
    return () => clearTimeout(t);
  }, [q, router]);

  const hits = useMemo(() => (data ? globalSearch(q, data) : []), [q, data]);
  const open = (h: SearchHit) => { if (!h.open) return; if (h.open.kind === 'monthly') openMonthlySponsorDrawer(h.open.id); else openSponsorDrawer(h.open.id); };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Search</h1>
        <p className="text-sm text-muted-foreground mt-1 break-words">Sponsors, monthly sponsors, family members and donations — by name, phone, email, receipt or transaction number.</p>
      </div>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone, receipt no…" className="pl-9" aria-label="Search" />
      </div>
      {!data && <p className="text-sm text-muted-foreground">Loading…</p>}
      {data && q.trim().length >= 2 && hits.length === 0 && <p className="text-sm text-muted-foreground">Nothing found for “{q.trim()}”.</p>}
      {KINDS.map((k) => {
        const list = hits.filter((h) => h.kind === k);
        if (!list.length) return null;
        return (
          <Card key={k} className="p-4">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">{SEARCH_KIND_LABELS[k]} ({list.length})</h2>
            <ul className="divide-y divide-border">
              {list.map((h) => (
                <li key={`${h.kind}-${h.id}`}>
                  <button type="button" onClick={() => open(h)} disabled={!h.open} className="w-full text-left py-2.5 hover:text-primary disabled:hover:text-foreground">
                    <div className="font-medium break-words">{h.title}</div>
                    {h.subtitle && <div className="text-xs text-muted-foreground break-words">{h.subtitle}</div>}
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}

export default function SearchPage() {
  return <AppLayout><Suspense fallback={null}><SearchScreen /></Suspense></AppLayout>;
}

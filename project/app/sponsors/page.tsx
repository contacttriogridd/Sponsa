'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { openSponsorDrawer } from '@/lib/drawer-store';
import { Plus, Search, Phone, MessageCircle, Mail, ChevronRight, UserRound } from 'lucide-react';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase/client';
import type { SpecialOccasion, Sponsor } from '@/lib/types';
import { formatCurrency } from '@/lib/constants';
import { Checkbox } from '@/components/ui/checkbox';
import { SponsorActionsMenu, useSponsorPermissions } from '@/components/shared/SponsorActionsMenu';
import { BulkSponsorActions } from '@/components/shared/BulkSponsorActions';
import { ACTION_LABELS } from '@/lib/sponsor-move';
import { EVENT_LABELS, EVENT_TABS, byNext, eventsBySponsor, isEventTab, type EventTab, type SponsorEvent } from '@/lib/event-categories';
import { unlinkedMonthly, type CountMonthly, type SponsorStatusFilter } from '@/lib/sponsor-totals';
import { cn } from '@/lib/utils';
import { categoryCounts, peopleByCategory } from '@/lib/sponsor-categories';
import { SponsorCategoryBreakdown } from '@/components/shared/SponsorCategoryBreakdown';
import { RecordDonationButton } from '@/components/shared/RecordDonationDialog';
import { type DonationCategory } from '@/lib/donations';
import { monthlyLinksOf, totalsByDonor, type DonorDonation } from '@/lib/donors';
import { selectAll } from '@/lib/select-all';
import { useDrawerDataChanged } from '@/lib/drawer-store';
import { PhoneLink } from '@/components/shared/PhoneLink';
import { buildCallLink, buildWhatsAppLink } from '@/lib/phone';
import { amountLabel } from '@/lib/amount';

/** The donation category a sponsors tab records into. */
const TAB_CATEGORY: Record<EventTab, DonationCategory> = {
  all: 'General', birthday: 'Birthday', child_birthday: 'Birthday', wedding_anniversary: 'Wedding Anniversary',
  death_anniversary: 'Memorial (Thithi)', other: 'Other',
};

const dayMonth = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

export default function SponsorsPage() {
  const { canEdit } = useSponsorPermissions();
  // Ticked sponsors for the bulk bar (26 Dec 2026).
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [occasions, setOccasions] = useState<SpecialOccasion[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('active');
  const [tab, setTab] = useState<EventTab>('all');
  const [loading, setLoading] = useState(true);
  const [totals, setTotals] = useState<Map<string, number>>(new Map());
  const [monthlySponsors, setMonthlySponsors] = useState<CountMonthly[]>([]);

  // ?q= from the header search and ?event= for the selected tab.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get('q');
    if (q) setQuery(q);
    const event = params.get('event');
    if (isEventTab(event)) setTab(event);
  }, []);

  const load = useCallback(async () => {
    const [s, o, d, m] = await Promise.all([
      supabase.from('sponsors').select('*').is('deleted_at', null).order('full_name'),
      supabase.from('special_occasions').select('*').eq('active', true),
      // Each sponsor's total is calculated from their donation rows: as the donor, including what they gave
      // as a linked monthly sponsor and for family members (20 Dec 2026, C22).
      selectAll((from, to) => supabase.from('donations').select('*').or('sponsor_id.not.is.null,monthly_sponsor_id.not.is.null').order('id').range(from, to)),
      // The All count also includes monthly sponsors with no regular sponsor record.
      supabase.from('monthly_sponsors').select('id, status, sponsor_id, deleted_at'),
    ]);
    setSponsors((s.data || []) as Sponsor[]);
    const monthly = (m.error ? [] : m.data || []) as CountMonthly[];
    if (!m.error) setMonthlySponsors(monthly);
    setOccasions((o.data || []) as SpecialOccasion[]);
    setTotals(totalsByDonor((d.data || []) as DonorDonation[], monthlyLinksOf(monthly)));
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  useDrawerDataChanged(load);

  function selectTab(next: EventTab) {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === 'all') url.searchParams.delete('event'); else url.searchParams.set('event', next);
    window.history.replaceState(window.history.state, '', url);
  }

  const events = useMemo(() => eventsBySponsor(occasions), [occasions]);

  // Status filter and search apply first; tabs then narrow by event.
  const base = sponsors.filter((s) => (filter === 'all' || s.status === filter)
    && (!query || [s.full_name, s.phone, s.whatsapp, s.email, s.sponsor_id].some((v) => v?.toLowerCase().includes(query.toLowerCase()))));

  // 16 Dec 2026 (C2): each category counts its people (sponsors and family members), listed by name below.
  const groups = useMemo(() => peopleByCategory(base, occasions), [base, occasions]);
  const counts = useMemo(() => ({
    // Every sponsor record counts once: the sponsors shown + unlinked monthly sponsors (not while searching).
    ...categoryCounts(groups),
    all: base.length + (query ? 0 : unlinkedMonthly(monthlySponsors, filter as SponsorStatusFilter, new Set(sponsors.map((x) => x.id))).length),
  } as Record<string, number>), [groups, base, monthlySponsors, filter, query]);

  const rows: { sponsor: Sponsor; shown: SponsorEvent[] }[] = tab === 'all'
    ? base.map((s) => ({ sponsor: s, shown: events.get(s.id) || [] }))
    : base
      .map((s) => ({ sponsor: s, shown: (events.get(s.id) || []).filter((e) => e.category === tab) }))
      .filter((r) => r.shown.length > 0)
      .sort((a, b) => byNext(a.shown[0], b.shown[0]));

  const allTicked = rows.length > 0 && rows.every((r) => selected.has(r.sponsor.id));
  const someTicked = rows.some((r) => selected.has(r.sponsor.id));
  function toggle(id: string, on: boolean) {
    setSelected((prev) => { const next = new Set(prev); if (on) next.add(id); else next.delete(id); return next; });
  }

  return (
    <AppLayout>
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">Relationships</p>
            <h1 className="text-2xl font-semibold mt-1">Sponsors</h1>
            <p className="text-sm text-muted-foreground mt-1">Keep every important connection close.</p>
          </div>
          <div className="flex gap-2">
            <RecordDonationButton variant="outline" preset={{ category: TAB_CATEGORY[tab] }} onSaved={() => load()} />
            <Link href="/sponsors/new"><Button><Plus className="h-4 w-4 mr-2" />Add Sponsor</Button></Link>
          </div>
        </div>

        <div className="-mx-4 px-4 lg:mx-0 lg:px-0 overflow-x-auto scrollbar-thin">
          <div className="flex gap-1 w-max lg:w-auto lg:flex-wrap pb-1">
            {EVENT_TABS.map((t) => (
              <Button key={t.key} variant={tab === t.key ? 'secondary' : 'ghost'} size="sm" className="whitespace-nowrap" onClick={() => selectTab(t.key)}>
                {t.label} <span className={cn('ml-1.5 rounded-full px-1.5 text-xs', tab === t.key ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>{counts[t.key] || 0}</span>
              </Button>
            ))}
          </div>
        </div>

        {!loading && <SponsorCategoryBreakdown groups={tab === 'all' ? groups : groups.filter((g) => g.key === tab)} total={counts.all} />}

        <Card className="p-3">
          <div className="flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name, phone, email or sponsor ID" className="pl-9" />
            </div>
            <div className="flex gap-1">
              {['active', 'archived', 'all'].map((f) => (
                <Button key={f} variant={filter === f ? 'secondary' : 'ghost'} size="sm" onClick={() => setFilter(f)} className="capitalize">{f}</Button>
              ))}
            </div>
          </div>
        </Card>

        <div className="flex items-center justify-between gap-2">
          {canEdit && rows.length > 0 ? (
            <label className="flex items-center gap-2 min-h-11 cursor-pointer text-sm">
              <Checkbox className="h-5 w-5" checked={allTicked ? true : someTicked ? 'indeterminate' : false}
                onCheckedChange={(v) => setSelected(v === true ? new Set(rows.map((r) => r.sponsor.id)) : new Set())} aria-label="Select all sponsors" />
              {ACTION_LABELS.selectAll}
            </label>
          ) : <span />}
          <p className="text-sm text-muted-foreground">{rows.length} sponsors</p>
        </div>

        <BulkSponsorActions kind="sponsor" items={rows.filter((r) => selected.has(r.sponsor.id)).map((r) => ({ id: r.sponsor.id, name: r.sponsor.full_name }))}
          onClear={() => setSelected(new Set())} onDone={() => { setSelected(new Set()); load(); }} />

        {loading ? (
          <div className="py-10 text-center text-muted-foreground">Loading sponsors...</div>
        ) : (
          <div className="grid gap-3">
            {rows.map(({ sponsor: s, shown }) => (
              <Card key={s.id} className="p-4 hover:shadow-md transition-shadow">
                <div className="flex items-center gap-3">
                  {canEdit && (
                    <label className="-ml-1 h-11 w-8 flex items-center justify-center shrink-0 cursor-pointer">
                      <Checkbox className="h-5 w-5" checked={selected.has(s.id)} onCheckedChange={(v) => toggle(s.id, v === true)} aria-label={`Select ${s.full_name}`} />
                    </label>
                  )}
                  <button type="button" aria-label={`Open ${s.full_name}`} onClick={() => openSponsorDrawer(s.id)} className="h-11 w-11 rounded-full bg-primary/10 flex items-center justify-center text-primary font-semibold shrink-0">
                    {s.full_name.split(' ').map((x) => x[0]).slice(0, 2).join('')}
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => openSponsorDrawer(s.id)} className="font-semibold hover:text-primary truncate text-left">{s.full_name}</button>
                      {s.status === 'archived' && <Badge variant="outline">Archived</Badge>}
                    </div>
                    <div className="text-sm text-muted-foreground mt-0.5">{s.sponsor_id || 'Sponsor'} {s.city && `· ${s.city}`}</div>
                    {shown.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {shown.slice(0, 3).map((e) => (
                          <Badge key={e.occasion.id} variant="outline" className="text-xs font-normal">
                            {EVENT_LABELS[e.category]}{e.next ? ` · ${dayMonth(e.next)}` : ''}
                          </Badge>
                        ))}
                        {shown.length > 3 && <span className="text-xs text-muted-foreground">+{shown.length - 3} more</span>}
                      </div>
                    )}
                  </div>
                  <div className="hidden sm:flex gap-1">
                    {s.phone && <PhoneLink href={buildCallLink(s.phone)} editHref={`/sponsors/${s.id}`}><Button variant="outline" size="icon" aria-label="Call"><Phone className="h-4 w-4" /></Button></PhoneLink>}
                    {(s.whatsapp || s.phone) && <PhoneLink href={buildWhatsAppLink(s.whatsapp || s.phone)} newTab editHref={`/sponsors/${s.id}`}><Button variant="outline" size="icon" aria-label="WhatsApp"><MessageCircle className="h-4 w-4" /></Button></PhoneLink>}
                    {s.email && <a href={`mailto:${s.email}`}><Button variant="outline" size="icon"><Mail className="h-4 w-4" /></Button></a>}
                  </div>
                  <div className="hidden md:block w-28 text-right">
                    <div className="font-semibold text-sm">{formatCurrency(totals.get(s.id) || 0)}</div>
                    <div className="text-xs text-muted-foreground">donated</div>
                    <div className="text-[11px] text-muted-foreground mt-0.5" title="Sponsorship amount">{s.sponsorship_amount != null ? `Pledge ${amountLabel(s.sponsorship_amount)}` : 'Amount not set'}</div>
                  </div>
                  <SponsorActionsMenu kind="sponsor" id={s.id} name={s.full_name} onChanged={() => load()} />
                  <Link href={`/sponsors/${s.id}`}><Button variant="ghost" size="icon"><ChevronRight className="h-5 w-5" /></Button></Link>
                </div>
              </Card>
            ))}
            {rows.length === 0 && (
              <Card className="py-14 text-center">
                <UserRound className="h-8 w-8 text-muted-foreground mx-auto mb-3" />
                <h3 className="font-semibold">No sponsors found</h3>
                <p className="text-sm text-muted-foreground mt-1">Try a different tab or search, or add a new sponsor.</p>
              </Card>
            )}
          </div>
        )}
      </div>
    </AppLayout>
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase/client';
import { useAuth } from '@/lib/auth-context';
import { notifyDrawerDataChanged } from '@/lib/drawer-store';
import { restoreSponsor } from '@/lib/sponsor-actions-store';
import { ACTION_LABELS, KIND_LABELS, actionError, type SponsorKind } from '@/lib/sponsor-move';
import { displayPhone } from '@/lib/phone';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

interface DeletedRow { kind: SponsorKind; id: string; name: string; phone: string | null; deleted_at: string; deleted_by_name: string | null; donations: number }

/**
 * Admin (26 Dec 2026): sponsors deleted from Sponsors or Monthly Sponsors (soft delete,
 * migration 00040). Their donations were never touched; Restore puts them back in their
 * list with their events, family members and reminders. Moved records are not listed here.
 */
export default function DeletedSponsorsPage() {
  const { appUser } = useAuth();
  const isAdmin = appUser?.role === 'admin';
  const [rows, setRows] = useState<DeletedRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [s, m] = await Promise.all([
      supabase.from('sponsors').select('id, full_name, whatsapp, phone, deleted_at, deleted_by_name').not('deleted_at', 'is', null).is('moved_at', null).order('deleted_at', { ascending: false }),
      supabase.from('monthly_sponsors').select('id, name, phone, deleted_at, deleted_by_name').not('deleted_at', 'is', null).is('moved_at', null).order('deleted_at', { ascending: false }),
    ]);
    if (s.error || m.error) { setError(actionError(s.error || m.error)); setRows([]); return; }
    const sponsors = (s.data || []) as { id: string; full_name: string; whatsapp: string | null; phone: string | null; deleted_at: string; deleted_by_name: string | null }[];
    const monthly = (m.data || []) as { id: string; name: string; phone: string | null; deleted_at: string; deleted_by_name: string | null }[];
    const [ds, dm] = await Promise.all([
      sponsors.length ? supabase.from('donations').select('sponsor_id').in('sponsor_id', sponsors.map((x) => x.id)) : Promise.resolve({ data: [] }),
      monthly.length ? supabase.from('donations').select('monthly_sponsor_id').in('monthly_sponsor_id', monthly.map((x) => x.id)) : Promise.resolve({ data: [] }),
    ]);
    const count = new Map<string, number>();
    for (const d of (ds.data || []) as { sponsor_id: string }[]) count.set(d.sponsor_id, (count.get(d.sponsor_id) || 0) + 1);
    for (const d of (dm.data || []) as { monthly_sponsor_id: string }[]) count.set(d.monthly_sponsor_id, (count.get(d.monthly_sponsor_id) || 0) + 1);
    setError(null);
    setRows([
      ...sponsors.map((x) => ({ kind: 'sponsor' as const, id: x.id, name: x.full_name, phone: x.whatsapp || x.phone, deleted_at: x.deleted_at, deleted_by_name: x.deleted_by_name, donations: count.get(x.id) || 0 })),
      ...monthly.map((x) => ({ kind: 'monthly' as const, id: x.id, name: x.name, phone: x.phone, deleted_at: x.deleted_at, deleted_by_name: x.deleted_by_name, donations: count.get(x.id) || 0 })),
    ].sort((a, b) => b.deleted_at.localeCompare(a.deleted_at)));
  }, []);
  useEffect(() => { if (isAdmin) load(); }, [isAdmin, load]);

  async function restore(r: DeletedRow) {
    setBusy(r.id);
    try {
      await restoreSponsor(r.kind, r.id);
      toast.success(`${r.name} restored to ${KIND_LABELS[r.kind]}`);
      notifyDrawerDataChanged();
      load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <AppLayout>
      <div className="max-w-3xl space-y-5">
        <Link href="/settings" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground min-h-11"><ArrowLeft className="h-4 w-4" /> Settings</Link>
        <div>
          <h1 className="text-2xl font-semibold">{ACTION_LABELS.deletedSponsors}</h1>
          <p className="text-sm text-muted-foreground mt-1 break-words">
            Deleted sponsors are hidden from lists, counts and reminders. Their donations stay in Donations and reports under their names. Restore puts them back with their events, family members and reminders.
          </p>
        </div>
        {!isAdmin ? <Card className="p-5 text-sm text-muted-foreground">Only an admin can see and restore deleted sponsors.</Card> : (
          <Card className="p-4 space-y-2">
            {error && <p className="text-sm text-destructive">{error}</p>}
            {!rows && <p className="text-sm text-muted-foreground">Loading…</p>}
            {rows?.map((r) => (
              <div key={`${r.kind}-${r.id}`} className="flex flex-wrap items-center gap-2 py-2 border-t border-border first:border-t-0">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium break-words">{r.name}</span>
                    <Badge variant="secondary" className="font-normal">{r.kind === 'sponsor' ? 'Sponsor' : 'Monthly'}</Badge>
                  </div>
                  <div className="text-xs text-muted-foreground break-words">
                    {r.phone ? `${displayPhone(r.phone)} · ` : ''}{r.donations} donation{r.donations === 1 ? '' : 's'} kept
                  </div>
                  <div className="text-xs text-muted-foreground">Deleted {when(r.deleted_at)}{r.deleted_by_name ? ` by ${r.deleted_by_name}` : ''}</div>
                </div>
                <Button variant="outline" className="h-11" onClick={() => restore(r)} disabled={busy === r.id}>
                  <RotateCcw className="h-4 w-4 mr-1.5" />{busy === r.id ? 'Restoring…' : ACTION_LABELS.restore}
                </Button>
              </div>
            ))}
            {rows && rows.length === 0 && !error && <p className="text-sm text-muted-foreground py-4 text-center">No deleted sponsors.</p>}
          </Card>
        )}
      </div>
    </AppLayout>
  );
}

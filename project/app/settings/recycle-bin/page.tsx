'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { groupDeleted, tableLabel, type DeletedBatch, type DeletedRecord } from '@/lib/activity';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

type MonthlyDeleted = { id: string; name: string; deleted_at: string; phone: string | null };

/** Admin: deleted sponsors, family members, occasions and donations — restore with everything removed along with them. */
export default function RecycleBinPage() {
  const { appUser } = useAuth();
  const isAdmin = appUser?.role === 'admin';
  const [rows, setRows] = useState<DeletedRecord[] | null>(null);
  const [monthly, setMonthly] = useState<MonthlyDeleted[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [d, m] = await Promise.all([
      supabase.from('deleted_records').select('id, batch, table_name, record_id, label, deleted_at, deleted_by_name, restored_at').order('deleted_at', { ascending: false }).limit(1000),
      // Moved records (migration 00040) are not deleted: they live on in the other list.
      supabase.from('monthly_sponsors').select('id, name, deleted_at, phone').not('deleted_at', 'is', null).is('moved_at', null).order('deleted_at', { ascending: false }),
    ]);
    if (d.error) setError(d.error.message);
    setRows((d.data || []) as DeletedRecord[]);
    setMonthly((m.data || []) as MonthlyDeleted[]);
  }, []);
  useEffect(() => { if (isAdmin) load(); }, [isAdmin, load]);

  const batches = useMemo(() => groupDeleted(rows || []), [rows]);
  const waiting = batches.filter((b) => !b.restored);

  async function restore(b: DeletedBatch) {
    setBusy(`b${b.batch}`);
    const { data, error: err } = await supabase.rpc('restore_deleted', { p_batch: b.batch });
    setBusy(null);
    if (err) { toast.error(err.message); return; }
    toast.success(`${b.main.label || tableLabel(b.main.table_name)} restored (${Number(data) || 0} record${Number(data) === 1 ? '' : 's'})`);
    notifyDrawerDataChanged();
    load();
  }

  async function restoreMonthly(m: MonthlyDeleted) {
    setBusy(m.id);
    const { error: err } = await supabase.rpc('restore_monthly_sponsor', { p_id: m.id });
    setBusy(null);
    if (err) { toast.error(err.message); return; }
    toast.success(`${m.name} restored`);
    notifyDrawerDataChanged();
    load();
  }

  return (
    <AppLayout>
      <div className="max-w-3xl space-y-5">
        <Link href="/settings" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Settings</Link>
        <div>
          <h1 className="text-2xl font-semibold">Recycle bin</h1>
          <p className="text-sm text-muted-foreground mt-1 break-words">Anything deleted is kept here. Restore puts it back with everything that was removed along with it (family, occasions, donations).</p>
        </div>
        {!isAdmin ? <Card className="p-5 text-sm text-muted-foreground">Only an admin can restore deleted records.</Card> : (
          <>
            {error && <Card className="p-4 text-sm text-destructive">{error}. Has migration 00037 been run?</Card>}
            {!rows && <p className="text-sm text-muted-foreground">Loading…</p>}

            {monthly.length > 0 && (
              <Card className="p-4 space-y-2">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Monthly sponsors ({monthly.length})</h2>
                {monthly.map((m) => (
                  <div key={m.id} className="flex flex-wrap items-center gap-2 py-2 border-t border-border first:border-t-0">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium break-words">{m.name}</div>
                      <div className="text-xs text-muted-foreground">Deleted {when(m.deleted_at)}</div>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => restoreMonthly(m)} disabled={busy === m.id}><RotateCcw className="h-4 w-4 mr-1.5" />Restore</Button>
                  </div>
                ))}
              </Card>
            )}

            <Card className="p-4 space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Deleted records ({waiting.length})</h2>
              {batches.map((b) => (
                <div key={b.batch} className="flex flex-wrap items-center gap-2 py-2 border-t border-border first:border-t-0">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary" className="font-normal">{tableLabel(b.main.table_name)}</Badge>
                      <span className="font-medium break-words">{b.main.label || '—'}</span>
                    </div>
                    {Object.keys(b.alsoRemoved).length > 0 && (
                      <div className="text-xs text-muted-foreground mt-0.5 break-words">With: {Object.entries(b.alsoRemoved).map(([k, n]) => `${n} ${k.toLowerCase()}${n === 1 ? '' : 's'}`).join(', ')}</div>
                    )}
                    <div className="text-xs text-muted-foreground">Deleted {when(b.main.deleted_at)} by {b.main.deleted_by_name || 'System'}</div>
                  </div>
                  {b.restored
                    ? <span className="text-xs text-success">Restored</span>
                    : <Button size="sm" variant="outline" onClick={() => restore(b)} disabled={busy === `b${b.batch}`}><RotateCcw className="h-4 w-4 mr-1.5" />Restore</Button>}
                </div>
              ))}
              {rows && batches.length === 0 && <p className="text-sm text-muted-foreground py-4 text-center">Nothing deleted.</p>}
            </Card>
          </>
        )}
      </div>
    </AppLayout>
  );
}

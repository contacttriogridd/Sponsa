'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { supabase } from '@/lib/supabase/client';
import { useAuth } from '@/lib/auth-context';
import { activityLine, changeSummary, tableLabel, type AuditEntry } from '@/lib/activity';
import { cn } from '@/lib/utils';

const PAGE = 100;
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** Admin: who added, changed or deleted what, and when (IST). Newest first. */
export default function ActivityLogPage() {
  const { appUser } = useAuth();
  const isAdmin = appUser?.role === 'admin';
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (from = 0) => {
    const { data, error: err } = await supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).range(from, from + PAGE - 1);
    if (err) { setError(err.message); setRows([]); return; }
    setRows((r) => [...(from ? r || [] : []), ...((data || []) as AuditEntry[])]);
    setMore((data || []).length === PAGE);
  }, []);
  useEffect(() => { if (isAdmin) load(); }, [isAdmin, load]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (rows || []).filter((e) => !q || [e.user_name, e.summary, e.action, tableLabel(e.entity_type)].some((v) => v?.toLowerCase().includes(q)));
  }, [rows, filter]);

  return (
    <AppLayout>
      <div className="max-w-3xl space-y-5">
        <Link href="/settings" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Settings</Link>
        <div>
          <h1 className="text-2xl font-semibold">Activity log</h1>
          <p className="text-sm text-muted-foreground mt-1 break-words">Every sponsor, family, occasion, donation, plan, template, calendar and settings change — who, what and when.</p>
        </div>
        {!isAdmin ? <Card className="p-5 text-sm text-muted-foreground">Only an admin can see the activity log.</Card> : (
          <>
            <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by person, name or action…" aria-label="Filter activity" />
            {error && <Card className="p-4 text-sm text-destructive">{error}. Has migration 00037 been run?</Card>}
            {!rows && <p className="text-sm text-muted-foreground">Loading…</p>}
            <Card className="divide-y divide-border">
              {shown.map((e) => (
                <div key={e.id} className="p-3">
                  <div className="text-sm break-words">
                    <span className={cn('font-medium', e.action === 'deleted' && 'text-destructive', e.action === 'restored' && 'text-success')}>{activityLine(e)}</span>
                  </div>
                  {changeSummary(e) && <div className="text-xs text-muted-foreground mt-0.5 break-words">{changeSummary(e)}</div>}
                  <div className="text-xs text-muted-foreground mt-0.5">{when(e.created_at)}</div>
                </div>
              ))}
              {rows && shown.length === 0 && <div className="p-6 text-center text-sm text-muted-foreground">No activity yet.</div>}
            </Card>
            {more && <Button variant="outline" onClick={() => load(rows?.length || 0)}>Load older</Button>}
          </>
        )}
      </div>
    </AppLayout>
  );
}

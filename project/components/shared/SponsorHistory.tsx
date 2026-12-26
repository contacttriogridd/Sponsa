'use client';

import { useCallback, useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { changeSummary, historyLine, type AuditEntry } from '@/lib/activity';
import { loadSponsorHistory } from '@/lib/sponsor-actions-store';
import { useDrawerDataChanged } from '@/lib/drawer-store';
import { ACTION_LABELS, type SponsorKind } from '@/lib/sponsor-move';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/**
 * History on the sponsor detail page / drawer (26 Dec 2026): every edit, move, category
 * change, delete and restore — who, when, old value → new value. From the activity log.
 */
export function SponsorHistory({ kind, id, bare = false }: { kind: SponsorKind; id: string; bare?: boolean }) {
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    loadSponsorHistory(kind, id).then((r) => { setRows(r); setError(''); }).catch((e: Error) => setError(e.message));
  }, [kind, id]);
  useEffect(() => { load(); }, [load]);
  useDrawerDataChanged(load);

  const body = (
    <div className="space-y-2">
      {!bare && <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground inline-flex items-center gap-1.5"><History className="h-4 w-4" />{ACTION_LABELS.history}</h3>}
      {error && <p className="text-sm text-destructive">{error}</p>}
      {!rows && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
      {rows && rows.length === 0 && <p className="text-sm text-muted-foreground">No changes recorded yet.</p>}
      <ul className="divide-y divide-border">
        {(rows || []).map((e) => {
          const changes = changeSummary(e);
          const kept = e.details?.kept || [];
          return (
            <li key={e.id} className="py-2 text-sm min-w-0">
              <div className="break-words">{historyLine(e)}</div>
              {changes && <div className="text-xs text-muted-foreground break-words">{changes}</div>}
              {kept.length > 0 && <div className="text-xs text-muted-foreground break-words">Kept: {kept.join(', ')}</div>}
              <div className="text-xs text-muted-foreground">{when(e.created_at)}</div>
            </li>
          );
        })}
      </ul>
    </div>
  );
  return bare ? body : <Card className="p-4">{body}</Card>;
}

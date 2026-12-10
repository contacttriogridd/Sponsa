'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase/client';
import { saveBlob } from '@/lib/export-download';
import { BACKUP_TABLES, backupFileName, type BackupFile } from '@/lib/backup';

const PAGE = 1000;

async function readAll(table: string): Promise<{ rows: unknown[]; error: string | null }> {
  const rows: unknown[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from(table).select('*').range(from, from + PAGE - 1);
    if (error) return { rows, error: error.message };
    rows.push(...(data || []));
    if (!data || data.length < PAGE) return { rows, error: null };
  }
}

/** Settings (admin): download every table as one JSON file, with record counts. */
export function BackupCard() {
  const [busy, setBusy] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<string, number | null> | null>(null);

  async function download() {
    const file: BackupFile = { app: 'VP Trust Sponsa', created_at: new Date().toISOString(), counts: {}, tables: {}, errors: {} };
    for (const t of BACKUP_TABLES) {
      setBusy(t);
      const { rows, error } = await readAll(t);
      if (error) { file.errors[t] = error; file.counts[t] = null; continue; }
      file.tables[t] = rows;
      file.counts[t] = rows.length;
    }
    setBusy(null);
    setCounts(file.counts);
    saveBlob(new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' }), backupFileName(file.created_at));
    toast.success('Backup downloaded');
  }

  return (
    <Card className="p-5 space-y-3">
      <h3 className="font-semibold text-sm text-muted-foreground uppercase tracking-wide">Data backup</h3>
      <p className="text-sm text-muted-foreground">
        Downloads every sponsor, family member, occasion, donation, reminder, template and setting as one JSON file. Take one before every update.
      </p>
      <Button onClick={download} disabled={!!busy}>
        <Download className="h-4 w-4 mr-2" />{busy ? `Reading ${busy}…` : 'Download backup (JSON)'}
      </Button>
      {counts && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
          {Object.entries(counts).filter(([, n]) => n != null).map(([t, n]) => <span key={t}>{t}: <b className="text-foreground">{n}</b></span>)}
        </div>
      )}
    </Card>
  );
}

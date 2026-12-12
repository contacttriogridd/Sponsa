'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Save } from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/lib/auth-context';
import type { RelationRow } from '@/lib/donation-masters';
import { loadMasterRows, newKey, saveOrder, saveRelation } from '@/lib/donation-masters-store';

/**
 * Admin: the relations offered for family members (Wife, Son, Daughter, …).
 * Rename in English / Tamil, reorder, switch off (hidden for new entries;
 * old records keep theirs) or add a new one. Nothing is deleted.
 */
export default function RelationsPage() {
  const { appUser } = useAuth();
  const isAdmin = appUser?.role === 'admin';
  const [rows, setRows] = useState<RelationRow[] | null>(null);
  const [ready, setReady] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState({ name_en: '', name_ta: '' });

  const load = useCallback(async () => {
    const r = await loadMasterRows();
    setReady(r.ready);
    setRows(r.relations);
  }, []);
  useEffect(() => { load(); }, [load]);

  const edit = (key: string, patch: Partial<RelationRow>) => setRows((l) => (l || []).map((r) => (r.key === key ? { ...r, ...patch } : r)));

  async function save(r: RelationRow) {
    if (!r.name_en.trim() || !r.name_ta.trim()) { toast.error('English and Tamil names are needed'); return; }
    setBusy(r.key);
    const err = await saveRelation({ ...r, name_en: r.name_en.trim(), name_ta: r.name_ta.trim() }, false);
    setBusy(null);
    if (err) { toast.error(err); return; }
    toast.success(`${r.name_en.trim()} saved`);
  }

  async function move(i: number, dir: -1 | 1) {
    if (!rows) return;
    const j = i + dir;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    setRows(next);
    const err = await saveOrder('relations', next.map((r) => r.key));
    if (err) toast.error(err);
  }

  async function add() {
    if (!form.name_en.trim() || !form.name_ta.trim()) { toast.error('Enter the English and Tamil names'); return; }
    const key = newKey(form.name_en, (rows || []).map((r) => r.key));
    setBusy('new');
    const err = await saveRelation({ key, name_en: form.name_en.trim(), name_ta: form.name_ta.trim(), active: true, sort_order: (rows?.length || 0) + 1 }, true);
    setBusy(null);
    if (err) { toast.error(err); return; }
    setForm({ name_en: '', name_ta: '' });
    toast.success('Relation added');
    load();
  }

  return (
    <AppLayout>
      <div className="max-w-3xl space-y-5">
        <Link href="/settings" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Settings</Link>
        <div>
          <h1 className="text-2xl font-semibold">Relations · உறவுமுறை</h1>
          <p className="text-sm text-muted-foreground mt-1 break-words">Offered when adding a family member and in Record Donation. Switching one off hides it for new entries; old records keep it.</p>
        </div>
        {!ready && <Card className="p-4 text-sm text-destructive">Relations need database migration 00038. Run it in the Supabase SQL Editor.</Card>}
        {!rows && <p className="text-sm text-muted-foreground">Loading…</p>}

        {(rows || []).map((r, i) => (
          <Card key={r.key} className="p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium break-words">{r.name_en}</span>
              <span className="text-sm text-muted-foreground break-words">{r.name_ta}</span>
              {r.builtin && <Badge variant="secondary" className="font-normal">Built-in</Badge>}
              {!r.active && <Badge variant="outline" className="font-normal">Off</Badge>}
              {isAdmin && (
                <span className="ml-auto flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${r.name_en} up`}><ArrowUp className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="sm" onClick={() => move(i, 1)} disabled={i === (rows?.length || 0) - 1} aria-label={`Move ${r.name_en} down`}><ArrowDown className="h-4 w-4" /></Button>
                </span>
              )}
            </div>
            {isAdmin && (
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto_auto] gap-2 items-center">
                <Input value={r.name_en} aria-label="English name" onChange={(e) => edit(r.key, { name_en: e.target.value })} />
                <Input value={r.name_ta} aria-label="Tamil name" onChange={(e) => edit(r.key, { name_ta: e.target.value })} />
                <label className="flex items-center gap-2 text-sm"><Switch checked={r.active} onCheckedChange={(v) => edit(r.key, { active: v })} disabled={r.key === 'self'} />Shown</label>
                <Button size="sm" onClick={() => save(r)} disabled={busy === r.key}><Save className="h-4 w-4 mr-1.5" />Save</Button>
              </div>
            )}
          </Card>
        ))}

        {isAdmin && rows && ready && (
          <Card className="p-4 space-y-3">
            <h2 className="font-semibold">Add a relation</h2>
            <div className="grid sm:grid-cols-2 gap-2">
              <Input value={form.name_en} placeholder="English, e.g. Cousin" aria-label="English name" onChange={(e) => setForm((f) => ({ ...f, name_en: e.target.value }))} />
              <Input value={form.name_ta} placeholder="Tamil, e.g. உறவினர்" aria-label="Tamil name" onChange={(e) => setForm((f) => ({ ...f, name_ta: e.target.value }))} />
            </div>
            <Button onClick={add} disabled={busy === 'new'}><Plus className="h-4 w-4 mr-1.5" />Add relation</Button>
          </Card>
        )}
      </div>
    </AppLayout>
  );
}

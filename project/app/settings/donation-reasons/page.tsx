'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Save } from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/lib/auth-context';
import type { ReasonRow } from '@/lib/donation-masters';
import { loadMasterRows, newKey, saveOrder, saveReason, saveSuggestionWindow } from '@/lib/donation-masters-store';

const blank = { name_en: '', name_ta: '', icon: '✨', per_person: false, is_yearly: false };

/**
 * Admin: Donation Reasons (Birthday, Death Anniversary, Annadhanam, …) —
 * English / Tamil names, icon, colour, yearly, lead days, a default thank-you
 * line, order and on/off — and how many days around an occasion it is suggested.
 */
export default function DonationReasonsPage() {
  const { appUser } = useAuth();
  const isAdmin = appUser?.role === 'admin';
  const [rows, setRows] = useState<ReasonRow[] | null>(null);
  const [ready, setReady] = useState(true);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [windowDays, setWindowDays] = useState('15');
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState(blank);

  const load = useCallback(async () => {
    const r = await loadMasterRows();
    setReady(r.ready);
    setRows(r.reasons);
    setOrgId(r.orgId);
    setWindowDays(String(r.windowDays));
  }, []);
  useEffect(() => { load(); }, [load]);

  const edit = (key: string, patch: Partial<ReasonRow>) => setRows((l) => (l || []).map((r) => (r.key === key ? { ...r, ...patch } : r)));

  async function save(r: ReasonRow) {
    if (!r.name_en.trim() || !r.name_ta.trim()) { toast.error('English and Tamil names are needed'); return; }
    const lead = r.lead_days == null || String(r.lead_days) === '' ? null : Math.min(30, Math.max(0, Math.round(Number(r.lead_days))));
    setBusy(r.key);
    const err = await saveReason({
      ...r, name_en: r.name_en.trim(), name_ta: r.name_ta.trim(), icon: r.icon.trim() || '✨', lead_days: Number.isFinite(lead) ? lead : null,
      colour: r.colour?.trim() || null, template_en: r.template_en?.trim() || null, template_ta: r.template_ta?.trim() || null,
    }, false);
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
    const err = await saveOrder('donation_reasons', next.map((r) => r.key));
    if (err) toast.error(err);
  }

  async function add() {
    if (!form.name_en.trim() || !form.name_ta.trim()) { toast.error('Enter the English and Tamil names'); return; }
    const key = newKey(form.name_en, (rows || []).map((r) => r.key));
    setBusy('new');
    const err = await saveReason({
      key, name_en: form.name_en.trim(), name_ta: form.name_ta.trim(), icon: form.icon.trim() || '✨', is_yearly: form.is_yearly, per_person: form.per_person,
      occasion_category: null, needs_note: false, active: true, sort_order: (rows?.length || 0) + 1,
    }, true);
    setBusy(null);
    if (err) { toast.error(err); return; }
    setForm(blank);
    toast.success('Reason added');
    load();
  }

  async function saveWindow() {
    if (!orgId) return;
    const n = Math.min(60, Math.max(0, Math.round(Number(windowDays))));
    if (!Number.isFinite(n)) { toast.error('Enter a number of days'); return; }
    setBusy('window');
    const err = await saveSuggestionWindow(orgId, n);
    setBusy(null);
    if (err) { toast.error(err); return; }
    setWindowDays(String(n));
    toast.success('Saved');
  }

  return (
    <AppLayout>
      <div className="max-w-3xl space-y-5">
        <Link href="/settings" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Settings</Link>
        <div>
          <h1 className="text-2xl font-semibold">Donation Reasons · நன்கொடைக் காரணங்கள்</h1>
          <p className="text-sm text-muted-foreground mt-1 break-words">The reasons in Record Donation. Switching one off hides it for new donations; old donations keep it.</p>
        </div>
        {!ready && <Card className="p-4 text-sm text-destructive">Donation Reasons need database migration 00038. Run it in the Supabase SQL Editor.</Card>}

        {isAdmin && ready && (
          <Card className="p-4 space-y-2">
            <Label htmlFor="window">Suggest a saved occasion within ± days of today</Label>
            <div className="flex gap-2 max-w-xs">
              <Input id="window" type="number" min={0} max={60} value={windowDays} onChange={(e) => setWindowDays(e.target.value)} />
              <Button onClick={saveWindow} disabled={busy === 'window'}><Save className="h-4 w-4 mr-1.5" />Save</Button>
            </div>
            <p className="text-xs text-muted-foreground">E.g. 15: a daughter&apos;s birthday within 15 days pre-selects “Daughter&apos;s Birthday”.</p>
          </Card>
        )}
        {!rows && <p className="text-sm text-muted-foreground">Loading…</p>}

        {(rows || []).map((r, i) => (
          <Card key={r.key} className="p-3 space-y-2" style={r.colour ? { borderLeft: `4px solid ${r.colour}` } : undefined}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xl" aria-hidden>{r.icon}</span>
              <span className="font-medium break-words">{r.name_en}</span>
              <span className="text-sm text-muted-foreground break-words">{r.name_ta}</span>
              {r.is_yearly && <Badge variant="secondary" className="font-normal">Yearly</Badge>}
              {r.per_person && <Badge variant="secondary" className="font-normal">Per person</Badge>}
              {!r.active && <Badge variant="outline" className="font-normal">Off</Badge>}
              {isAdmin && (
                <span className="ml-auto flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${r.name_en} up`}><ArrowUp className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="sm" onClick={() => move(i, 1)} disabled={i === (rows?.length || 0) - 1} aria-label={`Move ${r.name_en} down`}><ArrowDown className="h-4 w-4" /></Button>
                  <Button variant="outline" size="sm" onClick={() => setOpen(open === r.key ? null : r.key)}>{open === r.key ? 'Close' : 'Edit'}</Button>
                </span>
              )}
            </div>
            {isAdmin && open === r.key && (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-[4rem_1fr_1fr] gap-2">
                  <Input value={r.icon} aria-label="Icon" onChange={(e) => edit(r.key, { icon: e.target.value })} />
                  <Input value={r.name_en} aria-label="English name" onChange={(e) => edit(r.key, { name_en: e.target.value })} />
                  <Input value={r.name_ta} aria-label="Tamil name" onChange={(e) => edit(r.key, { name_ta: e.target.value })} />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
                  <div className="space-y-1">
                    <Label className="text-xs">Colour</Label>
                    <Input type="color" value={r.colour || '#f59e0b'} onChange={(e) => edit(r.key, { colour: e.target.value })} className="h-9 p-1" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Remind days before</Label>
                    <Input type="number" min={0} max={30} value={r.lead_days ?? ''} placeholder="Default" onChange={(e) => edit(r.key, { lead_days: e.target.value === '' ? null : Number(e.target.value) })} />
                  </div>
                  <label className="flex items-center gap-2 text-sm"><Switch checked={r.is_yearly} onCheckedChange={(v) => edit(r.key, { is_yearly: v })} />Yearly</label>
                  <label className="flex items-center gap-2 text-sm"><Switch checked={r.per_person} onCheckedChange={(v) => edit(r.key, { per_person: v })} />Per person</label>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Default thank-you line (English) — optional</Label>
                  <Textarea rows={2} value={r.template_en || ''} onChange={(e) => edit(r.key, { template_en: e.target.value })} placeholder="e.g. May {{member_name}} be blessed on this {{reason_label}}." />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Default thank-you line (Tamil) — optional</Label>
                  <Textarea rows={2} value={r.template_ta || ''} onChange={(e) => edit(r.key, { template_ta: e.target.value })} />
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-2 text-sm"><Switch checked={r.active} onCheckedChange={(v) => edit(r.key, { active: v })} />Shown</label>
                  <label className="flex items-center gap-2 text-sm"><Switch checked={r.needs_note} onCheckedChange={(v) => edit(r.key, { needs_note: v })} />Needs a note</label>
                  <Button size="sm" className="ml-auto" onClick={() => save(r)} disabled={busy === r.key}><Save className="h-4 w-4 mr-1.5" />Save</Button>
                </div>
              </div>
            )}
          </Card>
        ))}

        {isAdmin && rows && ready && (
          <Card className="p-4 space-y-3">
            <h2 className="font-semibold">Add a reason</h2>
            <div className="grid sm:grid-cols-[4rem_1fr_1fr] gap-2">
              <Input value={form.icon} aria-label="Icon" onChange={(e) => setForm((f) => ({ ...f, icon: e.target.value }))} />
              <Input value={form.name_en} placeholder="English, e.g. Retirement" aria-label="English name" onChange={(e) => setForm((f) => ({ ...f, name_en: e.target.value }))} />
              <Input value={form.name_ta} placeholder="Tamil, e.g. பணி ஓய்வு" aria-label="Tamil name" onChange={(e) => setForm((f) => ({ ...f, name_ta: e.target.value }))} />
            </div>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-sm"><Switch checked={form.is_yearly} onCheckedChange={(v) => setForm((f) => ({ ...f, is_yearly: v }))} />Yearly</label>
              <label className="flex items-center gap-2 text-sm"><Switch checked={form.per_person} onCheckedChange={(v) => setForm((f) => ({ ...f, per_person: v }))} />Per person (“Daughter&apos;s …”)</label>
            </div>
            <Button onClick={add} disabled={busy === 'new'}><Plus className="h-4 w-4 mr-1.5" />Add reason</Button>
          </Card>
        )}
      </div>
    </AppLayout>
  );
}

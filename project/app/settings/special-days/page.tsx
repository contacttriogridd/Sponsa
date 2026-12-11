'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase/client';
import { useAuth } from '@/lib/auth-context';
import { specialDayKey, type SpecialDayType } from '@/lib/observances';
import { ensureSpecialDayTypes } from '@/lib/observances-store';

const blank = { name_en: '', name_ta: '', icon: '🙏', twice_monthly: false };

/**
 * Admin: the special day types on the Star Calendar (Amavasai, Pournami, …).
 * Rename them in English / Tamil, change the icon, switch one off, or add a
 * new type — then import its dates in Settings → Calendar (CSV event_en = the English name).
 */
export default function SpecialDayTypesPage() {
  const { appUser } = useAuth();
  const isAdmin = appUser?.role === 'admin';
  const [types, setTypes] = useState<SpecialDayType[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState(blank);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.from('special_day_types').select('*').order('sort_order').order('name_en');
    if (err) { setError(err.message); setTypes([]); return; }
    setTypes((data || []) as SpecialDayType[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  const edit = (key: string, patch: Partial<SpecialDayType>) => setTypes((l) => (l || []).map((t) => (t.key === key ? { ...t, ...patch } : t)));

  async function save(t: SpecialDayType) {
    if (!t.name_en.trim() || !t.name_ta.trim()) { toast.error('English and Tamil names are needed'); return; }
    setBusy(t.key);
    const { error: err } = await supabase.from('special_day_types').update({
      name_en: t.name_en.trim(), name_ta: t.name_ta.trim(), short_en: t.short_en?.trim() || null, icon: t.icon.trim() || '🙏',
      twice_monthly: t.twice_monthly, active: t.active, updated_at: new Date().toISOString(),
    }).eq('key', t.key);
    setBusy(null);
    if (err) { toast.error(err.message); return; }
    await ensureSpecialDayTypes(true);
    toast.success(`${t.name_en} saved`);
  }

  async function add() {
    const key = specialDayKey(form.name_en);
    if (!key || !form.name_ta.trim()) { toast.error('Enter the English and Tamil names'); return; }
    if ((types || []).some((t) => t.key === key)) { toast.error('That type already exists'); return; }
    setBusy('new');
    const { error: err } = await supabase.from('special_day_types').insert({
      key, name_en: form.name_en.trim(), name_ta: form.name_ta.trim(), short_en: form.name_en.trim(), icon: form.icon.trim() || '🙏',
      twice_monthly: form.twice_monthly, active: true, builtin: false, sort_order: 100 + (types?.length || 0),
    });
    setBusy(null);
    if (err) { toast.error(err.message); return; }
    setForm(blank);
    await ensureSpecialDayTypes(true);
    toast.success(`${form.name_en.trim()} added. Import its dates in Settings → Calendar.`);
    load();
  }

  async function remove(t: SpecialDayType) {
    if (!window.confirm(`Delete “${t.name_en}”? Its calendar dates must be removed first.`)) return;
    setBusy(t.key);
    const { error: err } = await supabase.from('special_day_types').delete().eq('key', t.key);
    setBusy(null);
    if (err) { toast.error(err.code === '23503' ? 'This type still has calendar dates. Switch it off instead.' : err.message); return; }
    await ensureSpecialDayTypes(true);
    load();
  }

  return (
    <AppLayout>
      <div className="max-w-3xl space-y-5">
        <Link href="/settings" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Settings</Link>
        <div>
          <h1 className="text-2xl font-semibold">Special day types</h1>
          <p className="text-sm text-muted-foreground mt-1 break-words">விசேஷ நாட்கள் — names, icons and on/off for Amavasai, Pournami and the other days on the Star Calendar. Lead days are in Settings → Reminders.</p>
        </div>
        {error && <Card className="p-4 text-sm text-destructive">{error}. Has migration 00037 been run?</Card>}
        {!types && <p className="text-sm text-muted-foreground">Loading…</p>}

        {(types || []).map((t) => (
          <Card key={t.key} className="p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xl" aria-hidden>{t.icon}</span>
              <span className="font-medium break-words">{t.name_en}</span>
              <span className="text-sm text-muted-foreground break-words">{t.name_ta}</span>
              {t.builtin && <Badge variant="secondary" className="font-normal">Built-in</Badge>}
              {!t.active && <Badge variant="outline" className="font-normal">Off</Badge>}
            </div>
            {isAdmin && (
              <>
                <div className="grid sm:grid-cols-[4rem_1fr_1fr] gap-2">
                  <Input value={t.icon} aria-label="Icon" onChange={(e) => edit(t.key, { icon: e.target.value })} />
                  <Input value={t.name_en} aria-label="English name" onChange={(e) => edit(t.key, { name_en: e.target.value })} />
                  <Input value={t.name_ta} aria-label="Tamil name" onChange={(e) => edit(t.key, { name_ta: e.target.value })} />
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-2 text-sm"><Switch checked={t.active} onCheckedChange={(v) => edit(t.key, { active: v })} />Shown</label>
                  {!t.builtin && <label className="flex items-center gap-2 text-sm"><Switch checked={t.twice_monthly} onCheckedChange={(v) => edit(t.key, { twice_monthly: v })} />Twice a month (வளர்பிறை / தேய்பிறை)</label>}
                  <div className="ml-auto flex gap-2">
                    {!t.builtin && <Button variant="ghost" size="sm" onClick={() => remove(t)} disabled={busy === t.key} aria-label={`Delete ${t.name_en}`}><Trash2 className="h-4 w-4" /></Button>}
                    <Button size="sm" onClick={() => save(t)} disabled={busy === t.key}><Save className="h-4 w-4 mr-1.5" />Save</Button>
                  </div>
                </div>
              </>
            )}
          </Card>
        ))}

        {isAdmin && types && !error && (
          <Card className="p-4 space-y-3">
            <h2 className="font-semibold">Add a type</h2>
            <div className="grid sm:grid-cols-[4rem_1fr_1fr] gap-2">
              <Input value={form.icon} aria-label="Icon" onChange={(e) => setForm((f) => ({ ...f, icon: e.target.value }))} />
              <Input value={form.name_en} placeholder="English name, e.g. Thai Poosam" aria-label="English name" onChange={(e) => setForm((f) => ({ ...f, name_en: e.target.value }))} />
              <Input value={form.name_ta} placeholder="Tamil name, e.g. தைப்பூசம்" aria-label="Tamil name" onChange={(e) => setForm((f) => ({ ...f, name_ta: e.target.value }))} />
            </div>
            <label className="flex items-center gap-2 text-sm"><Switch checked={form.twice_monthly} onCheckedChange={(v) => setForm((f) => ({ ...f, twice_monthly: v }))} />Twice a month</label>
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={add} disabled={busy === 'new'}><Plus className="h-4 w-4 mr-1.5" />Add type</Button>
              {form.name_en.trim() && <Label className="text-xs text-muted-foreground font-normal">In the CSV, write event_en as “{form.name_en.trim()}”.</Label>}
            </div>
          </Card>
        )}
      </div>
    </AppLayout>
  );
}

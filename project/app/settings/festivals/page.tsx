'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, ChevronDown, ChevronUp, Plus, Save } from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/lib/supabase/client';
import { useAuth } from '@/lib/auth-context';
import {
  DATE_STATUS_LABELS, DEFAULT_FESTIVAL_LAYOUTS, festivalDateIn, festivalKeyFrom,
  type Festival, type FestivalCategory, type FestivalDate,
} from '@/lib/festival';
import { loadFestivalData, type FestivalData } from '@/lib/festival-store';

type Draft = Pick<Festival, 'name_en' | 'name_ta'> & { emoji: string; wish_en: string; wish_ta: string; fixed_date: string; sort_order: string };
const EMPTY: Draft = { name_en: '', name_ta: '', emoji: '', wish_en: '', wish_ta: '', fixed_date: '', sort_order: '' };
const toDraft = (f: Festival): Draft => ({
  name_en: f.name_en, name_ta: f.name_ta, emoji: f.emoji || '', wish_en: f.wish_en || '', wish_ta: f.wish_ta || '',
  fixed_date: f.fixed_date || '', sort_order: String(f.sort_order ?? ''),
});
const FIXED = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function validate(d: Draft): string | null {
  if (!d.name_en.trim() || !d.name_ta.trim()) return 'Enter the name in English and Tamil.';
  if (d.fixed_date && !FIXED.test(d.fixed_date)) return 'Same date every year must be MM-DD, for example 01-26.';
  if (d.sort_order && !/^\d+$/.test(d.sort_order)) return 'Order must be a whole number.';
  return null;
}
const payload = (d: Draft) => ({
  name_en: d.name_en.trim(), name_ta: d.name_ta.trim(), emoji: d.emoji.trim() || null,
  wish_en: d.wish_en.trim() || null, wish_ta: d.wish_ta.trim() || null,
  fixed_date: d.fixed_date.trim() || null, ...(d.sort_order ? { sort_order: Number(d.sort_order) } : {}),
  updated_at: new Date().toISOString(),
});
const migrationHint = (msg: string) => (/emoji|wish_|fixed_date|festival_dates|schema cache/.test(msg) ? 'This needs database migration 00042.' : 'Unable to save. Please try again.');

/** Settings → Festivals: add, edit, turn on/off, set dates and edit wishes. */
export default function FestivalSettingsPage() {
  const { appUser } = useAuth();
  const canEdit = appUser?.role === 'admin' || appUser?.role === 'collector';
  const [data, setData] = useState<FestivalData | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY);

  const load = useCallback(async () => {
    try { setData(await loadFestivalData()); setError(''); } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load festivals.'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function addFestival() {
    const problem = validate(draft);
    if (problem) { toast.error(problem); return; }
    const taken = new Set((data?.festivals || []).map((f) => f.key));
    const base = festivalKeyFrom(draft.name_en);
    let key = base;
    for (let i = 2; taken.has(key); i += 1) key = `${base}_${i}`;
    const nextSort = Math.max(0, ...(data?.festivals || []).map((f) => f.sort_order || 0)) + 1;
    const { data: row, error: e } = await supabase.from('festivals')
      .insert({ key, is_active: true, sort_order: nextSort, ...payload(draft) }).select('id').single();
    if (e || !row) { toast.error(migrationHint(e?.message || '')); return; }
    // The four editable templates, from the standard layouts ({{festival_wish}} is the festival's own line).
    const templates = (['general', 'monthly'] as FestivalCategory[]).flatMap((category) => (['en', 'ta'] as const).map((language) => ({
      festival_id: row.id, category, language, body: DEFAULT_FESTIVAL_LAYOUTS[category][language], default_body: DEFAULT_FESTIVAL_LAYOUTS[category][language],
    })));
    const t = await supabase.from('festival_templates').insert(templates);
    if (t.error) toast.error('Festival added, but its templates could not be created. Please try again from this page.');
    else toast.success(`${draft.name_en} added. Set its date below.`);
    setAdding(false);
    setDraft(EMPTY);
    await load();
    setOpen(row.id);
  }

  return (
    <AppLayout>
      <div className="max-w-3xl space-y-5">
        <div>
          <Link href="/settings" className="text-sm text-muted-foreground inline-flex items-center gap-1 hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" />Settings</Link>
          <h1 className="text-2xl font-semibold mt-1">Festivals · பண்டிகைகள்</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Names, emoji, wish lines and dates for Festival Wishes. Dates are never calculated: enter each year&apos;s date when it is known.
            New Year, Republic Day, Independence Day and Christmas use their same date every year.
          </p>
        </div>

        {error && <Card className="p-4 text-sm text-destructive">{error}</Card>}
        {data && !data.datesReady && <Card className="p-4 text-sm text-warning border-warning/40">Festival dates need database migration 00042. Run it in the Supabase SQL Editor.</Card>}

        {canEdit && (adding ? (
          <Card className="p-4 space-y-3">
            <h3 className="font-semibold">Add festival · புதிய பண்டிகை</h3>
            <FestivalFields draft={draft} setDraft={setDraft} />
            <p className="text-xs text-muted-foreground">Four message templates (Sponsors and Monthly Sponsors, Tamil and English) are created from the standard layout. Edit them on the Festival Wishes page.</p>
            <div className="flex gap-2 justify-end">
              <Button variant="ghost" className="h-11" onClick={() => { setAdding(false); setDraft(EMPTY); }}>Cancel</Button>
              <Button className="h-11" onClick={addFestival}><Plus className="h-4 w-4 mr-1.5" />Add festival</Button>
            </div>
          </Card>
        ) : (
          <Button className="h-11" onClick={() => setAdding(true)}><Plus className="h-4 w-4 mr-1.5" />Add festival</Button>
        ))}

        {!data ? (!error && <p className="text-sm text-muted-foreground">Loading…</p>) : (
          <div className="space-y-2">
            {[...data.festivals].sort((a, b) => a.sort_order - b.sort_order || a.name_en.localeCompare(b.name_en)).map((f) => (
              <FestivalRow key={f.id} festival={f} data={data} canEdit={canEdit} open={open === f.id} onToggle={() => setOpen(open === f.id ? null : f.id)} onSaved={load} />
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}

function FestivalFields({ draft, setDraft, disabled }: { draft: Draft; setDraft: (d: Draft) => void; disabled?: boolean }) {
  const field = (k: keyof Draft) => ({ value: draft[k], disabled, onChange: (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value }) });
  return (
    <div className="grid sm:grid-cols-2 gap-3">
      <div className="space-y-1.5"><Label>Name (English)</Label><Input {...field('name_en')} placeholder="Onam" /></div>
      <div className="space-y-1.5"><Label>Name (Tamil)</Label><Input lang="ta" {...field('name_ta')} placeholder="ஓணம்" /></div>
      <div className="space-y-1.5"><Label>Emoji</Label><Input {...field('emoji')} placeholder="🌼" /></div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5"><Label>Same date every year</Label><Input {...field('fixed_date')} placeholder="MM-DD" /></div>
        <div className="space-y-1.5"><Label>Order</Label><Input inputMode="numeric" {...field('sort_order')} placeholder="1" /></div>
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <Label>Wish line (Tamil) · {'{{festival_wish}}'}</Label>
        <Textarea lang="ta" rows={2} {...field('wish_ta')} placeholder="உங்களுக்கும் உங்கள் குடும்பத்தினருக்கும் இனிய … நல்வாழ்த்துகள்!" />
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <Label>Wish line (English) · {'{{festival_wish}}'}</Label>
        <Textarea rows={2} {...field('wish_en')} placeholder="Wishing you and your family a happy …!" />
        <p className="text-xs text-muted-foreground">You can use {'{{year}}'} in a wish line, for example “Happy New Year {'{{year}}'}!”.</p>
      </div>
    </div>
  );
}

function FestivalRow({ festival: f, data, canEdit, open, onToggle, onSaved }: {
  festival: Festival; data: FestivalData; canEdit: boolean; open: boolean; onToggle: () => void; onSaved: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(toDraft(f));
  useEffect(() => { setDraft(toDraft(f)); }, [f]);
  const occ = data.occurrences.find((o) => o.festival.id === f.id);
  const ty = Number(data.today.slice(0, 4));

  async function save() {
    const problem = validate(draft);
    if (problem) { toast.error(problem); return; }
    const { error } = await supabase.from('festivals').update(payload(draft)).eq('id', f.id);
    if (error) { toast.error(migrationHint(error.message)); return; }
    toast.success('Festival saved');
    onSaved();
  }
  async function setActive(on: boolean) {
    const { error } = await supabase.from('festivals').update({ is_active: on }).eq('id', f.id);
    if (error) { toast.error('Unable to save. Please try again.'); return; }
    toast.success(on ? `${f.name_en} turned on` : `${f.name_en} turned off — it no longer shows on Festival Wishes`);
    onSaved();
  }

  return (
    <Card className={`p-3 ${f.is_active ? '' : 'opacity-70'}`}>
      <div className="flex items-center gap-3">
        <span className="text-2xl leading-none w-8 text-center" aria-hidden>{f.emoji || '🎊'}</span>
        <button type="button" className="flex-1 min-w-0 text-left min-h-11" onClick={onToggle}>
          <div className="font-medium break-words">{f.name_en} · {f.name_ta}</div>
          <div className="text-xs text-muted-foreground">
            {occ?.date ? `${occ.date}${occ.status === 'confirm_date' ? ` · ${DATE_STATUS_LABELS.confirm_date}` : ''}` : `${DATE_STATUS_LABELS[occ?.status === 'confirm_date' ? 'confirm_date' : 'set_date']} (${occ?.year ?? ty})`}
            {!f.is_active && ' · Off'}
          </div>
        </button>
        {canEdit && <Switch checked={f.is_active} onCheckedChange={setActive} aria-label={`${f.name_en} on or off`} />}
        <Button variant="ghost" size="icon" className="h-10 w-10" onClick={onToggle} aria-label={open ? 'Close' : 'Edit'}>{open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}</Button>
      </div>
      {open && (
        <div className="mt-3 pt-3 border-t border-border space-y-4">
          <FestivalFields draft={draft} setDraft={setDraft} disabled={!canEdit} />
          {canEdit && <div className="flex justify-end"><Button className="h-11" onClick={save}><Save className="h-4 w-4 mr-1.5" />Save festival</Button></div>}
          <div className="space-y-2">
            <h4 className="text-sm font-semibold">Dates · தேதிகள்</h4>
            {[ty, ty + 1].map((year) => <DateRow key={year} festival={f} year={year} dates={data.dates} canEdit={canEdit && data.datesReady} onSaved={onSaved} />)}
          </div>
        </div>
      )}
    </Card>
  );
}

function DateRow({ festival: f, year, dates, canEdit, onSaved }: { festival: Festival; year: number; dates: FestivalDate[]; canEdit: boolean; onSaved: () => void }) {
  const stored = dates.find((d) => d.festival_id === f.id && d.year === year);
  const effective = festivalDateIn(f, year, dates);
  const [value, setValue] = useState(effective?.date || '');
  useEffect(() => { setValue(festivalDateIn(f, year, dates)?.date || ''); }, [f, year, dates]);
  const fixedOnly = !stored && !!effective; // from "same date every year"

  async function save() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.slice(0, 4) !== String(year)) { toast.error(`Pick a date in ${year}.`); return; }
    const { error } = await supabase.from('festival_dates')
      .upsert({ festival_id: f.id, year, date: value, confirmed: true, updated_at: new Date().toISOString() }, { onConflict: 'festival_id,year' });
    if (error) { toast.error(migrationHint(error.message)); return; }
    toast.success(`${f.name_en} ${year}: date saved`);
    onSaved();
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-12 text-sm font-medium">{year}</span>
      <Input type="date" className="h-11 w-auto" value={value} min={`${year}-01-01`} max={`${year}-12-31`} onChange={(e) => setValue(e.target.value)} disabled={!canEdit} />
      {stored?.confirmed && stored.date === value && <Badge variant="outline" className="text-success border-success/30 bg-success/10 font-normal"><CheckCircle2 className="h-3 w-3 mr-1" />Confirmed</Badge>}
      {fixedOnly && <Badge variant="secondary" className="font-normal">Same date every year</Badge>}
      {!effective && <Badge variant="outline" className="text-warning border-warning/40 font-normal">{dates.some((d) => d.festival_id === f.id && d.year < year) ? DATE_STATUS_LABELS.confirm_date : DATE_STATUS_LABELS.set_date}</Badge>}
      {canEdit && (!stored || !stored.confirmed || stored.date !== value) && value && (
        <Button size="sm" variant="outline" className="h-10" onClick={save}>{stored ? 'Save date' : fixedOnly ? 'Confirm' : 'Set date'}</Button>
      )}
    </div>
  );
}

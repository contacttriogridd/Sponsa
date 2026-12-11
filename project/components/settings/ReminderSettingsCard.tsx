'use client';

import { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PhoneInput, phoneForSave } from '@/components/shared/PhoneInput';
import { supabase } from '@/lib/supabase/client';
import { useAuth } from '@/lib/auth-context';
import { OBSERVANCE_KEYS, OBSERVANCE_META } from '@/lib/observances';
import { WEEK_DAYS, leadDaysFrom, type LeadDays } from '@/lib/reminders-due';
import { DEFAULT_LUNAR_REMINDER_DAYS } from '@/lib/monthly-reminders';
import { pickerCodes, type PickerCode } from '@/lib/phone';
import { setPickerCodes } from '@/lib/country-codes-store';
import { clearAckContext } from '@/components/shared/AcknowledgmentButton';

type Row = { key: string; label: string; ta?: string; fallback: number };
type Extra = { name: string; whatsapp: string };

/**
 * Admin: days before each type of date its reminder shows, more people who
 * get every donation acknowledgment, and the phone picker's country list
 * (migration 00037). Reminders are made every day at 6:00 AM IST.
 */
export function ReminderSettingsCard() {
  const { appUser } = useAuth();
  const isAdmin = appUser?.role === 'admin';
  const [orgId, setOrgId] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [lead, setLead] = useState<Record<string, string>>({});
  const [extras, setExtras] = useState<Extra[]>([]);
  const [codes, setCodes] = useState<PickerCode[]>(pickerCodes(null));
  const [ready, setReady] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const [{ data: org }, { data: occ }, { data: sdt }] = await Promise.all([
        supabase.from('organization_settings').select('*').limit(1).maybeSingle(),
        supabase.from('occasion_types').select('key, name_en, name_ta, is_active, sort_order').order('sort_order'),
        supabase.from('special_day_types').select('key, name_en, name_ta, active, sort_order').order('sort_order'),
      ]);
      const o = (org || {}) as Record<string, unknown>;
      setOrgId((o.id as string) || null);
      setReady('lead_days' in o);
      const lunar = (o.lunar_reminder_days as number | null) ?? DEFAULT_LUNAR_REMINDER_DAYS;
      const specials: Row[] = sdt?.length
        ? (sdt as { key: string; name_en: string; name_ta: string; active: boolean }[]).filter((t) => t.active).map((t) => ({ key: t.key, label: t.name_en, ta: t.name_ta, fallback: lunar }))
        : OBSERVANCE_KEYS.map((k) => ({ key: k, label: OBSERVANCE_META[k].en, ta: OBSERVANCE_META[k].ta, fallback: lunar }));
      const occasions: Row[] = ((occ || []) as { key: string; name_en: string; name_ta: string; is_active: boolean }[])
        .filter((t) => t.is_active).map((t) => ({ key: t.key, label: t.name_en, ta: t.name_ta, fallback: WEEK_DAYS }));
      setRows([{ key: 'fixed_day', label: 'Monthly sponsorship (day of month)', ta: 'மாதாந்திர நன்கொடை', fallback: WEEK_DAYS }, ...specials, ...occasions]);
      const saved = leadDaysFrom(o.lead_days);
      setLead(Object.fromEntries(Object.entries(saved).map(([k, v]) => [k, String(v)])));
      setExtras(Array.isArray(o.ack_extra_recipients) ? (o.ack_extra_recipients as Extra[]).map((x) => ({ name: x.name || '', whatsapp: x.whatsapp || '' })) : []);
      setCodes(pickerCodes(o.country_codes ?? null));
    })();
  }, []);

  async function save() {
    if (!orgId) return;
    const cleanExtras: Extra[] = [];
    for (const x of extras) {
      if (!x.name.trim() && !x.whatsapp.trim()) continue;
      const p = phoneForSave(x.whatsapp);
      if (!p.value) { toast.error(`${x.name || 'Recipient'}: ${p.error || 'enter a valid WhatsApp number'}`); return; }
      cleanExtras.push({ name: x.name.trim(), whatsapp: p.value });
    }
    const leadDays: LeadDays = leadDaysFrom(Object.fromEntries(Object.entries(lead).filter(([, v]) => v.trim() !== '')));
    const list = pickerCodes(codes);
    setBusy(true);
    const { error } = await supabase.from('organization_settings')
      .update({ lead_days: leadDays, ack_extra_recipients: cleanExtras, country_codes: list }).eq('id', orgId);
    setBusy(false);
    if (error) { toast.error(error.code === 'PGRST204' ? 'Run database migration 00037 first.' : error.message); return; }
    setPickerCodes(list);
    setCodes(list);
    clearAckContext();
    toast.success('Reminder settings saved');
  }

  if (!isAdmin) return null;

  return (
    <Card className="p-5 space-y-5">
      <div>
        <h3 className="font-semibold text-sm text-muted-foreground uppercase tracking-wide">Reminders &amp; acknowledgments</h3>
        <p className="text-xs text-muted-foreground mt-1">Reminders are made every day at 6:00 AM IST (and when the dashboard opens).</p>
      </div>
      {ready === false && <p className="text-sm text-destructive">Run database migration 00037 to use these settings.</p>}

      <section className="space-y-2">
        <Label>Lead days — show the reminder this many days before</Label>
        <div className="divide-y divide-border rounded-lg border border-border">
          {rows.map((r) => (
            <div key={r.key} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1 text-sm break-words">{r.label}{r.ta ? <span className="block text-xs text-muted-foreground">{r.ta}</span> : null}</div>
              <Input type="number" min={0} max={30} inputMode="numeric" className="w-20" value={lead[r.key] ?? ''} placeholder={String(r.fallback)}
                aria-label={`Lead days for ${r.label}`} onChange={(e) => setLead((l) => ({ ...l, [r.key]: e.target.value }))} />
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Blank uses the default shown (0–30 days).</p>
      </section>

      <section className="space-y-2">
        <Label>Also send every donation acknowledgment to</Label>
        <p className="text-xs text-muted-foreground">Besides the main recipient in Admin WhatsApp (Udhaya Sir). With the WhatsApp API they get it automatically; otherwise tap their initials next to “Send ack”.</p>
        {extras.map((x, i) => (
          <div key={i} className="grid sm:grid-cols-[1fr_1.4fr_auto] gap-2 items-start">
            <Input value={x.name} placeholder="Name" aria-label="Recipient name" onChange={(e) => setExtras((l) => l.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} />
            <PhoneInput value={x.whatsapp} onChange={(v) => setExtras((l) => l.map((y, j) => (j === i ? { ...y, whatsapp: v } : y)))} />
            <Button type="button" variant="ghost" size="icon" aria-label="Remove recipient" onClick={() => setExtras((l) => l.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => setExtras((l) => [...l, { name: '', whatsapp: '' }])}><Plus className="h-4 w-4 mr-1.5" />Add recipient</Button>
      </section>

      <section className="space-y-2">
        <Label>Country codes in the phone picker</Label>
        <p className="text-xs text-muted-foreground">India (+91) is always first and the default. Any other number can still be typed with “+”.</p>
        {codes.map((c, i) => (
          <div key={i} className="grid grid-cols-[3.5rem_5rem_1fr_auto] gap-2 items-center">
            <Input value={c.flag} aria-label="Flag" onChange={(e) => setCodes((l) => l.map((y, j) => (j === i ? { ...y, flag: e.target.value } : y)))} />
            <Input value={c.code} inputMode="numeric" aria-label="Code" disabled={c.code === '91' && i === 0}
              onChange={(e) => setCodes((l) => l.map((y, j) => (j === i ? { ...y, code: e.target.value.replace(/\D/g, '').slice(0, 4) } : y)))} />
            <Input value={c.name} aria-label="Country" onChange={(e) => setCodes((l) => l.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} />
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove +${c.code}`} disabled={c.code === '91'} onClick={() => setCodes((l) => l.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => setCodes((l) => [...l, { code: '', name: '', flag: '🌐' }])}><Plus className="h-4 w-4 mr-1.5" />Add country</Button>
      </section>

      <Button onClick={save} disabled={busy || !orgId || ready === false}><Save className="h-4 w-4 mr-2" />{busy ? 'Saving…' : 'Save reminder settings'}</Button>
    </Card>
  );
}

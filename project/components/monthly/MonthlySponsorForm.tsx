'use client';

import { RECURRENCE_OPTIONS, recurrenceOf, type ReminderRecurrence } from '@/lib/monthly-reminders';
import { useEffect, useState } from 'react';
import { AlertTriangle, Save, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DatePicker } from '@/components/shared/DatePicker';
import { AstroCombobox } from '@/components/monthly/AstroCombobox';
import { FamilyMembersSection, familyMemberRow, type FamilyMemberDraft } from '@/components/monthly/FamilyMembersSection';
import { SponsorEventsPicker, eventDraftsFrom, sponsorEventsFromDrafts, type EventDraft } from '@/components/monthly/SponsorEventsPicker';
import { supabase } from '@/lib/supabase/client';
import { useAuth } from '@/lib/auth-context';
import { RAASIS, STARS, astroLabel, isValidCombination, padamNote, raasisOfStar, starsInRaasi } from '@/lib/natchathiram';
import { MONTHLY_STATUS_LABELS } from '@/lib/monthly-sponsors';
import type { MonthlySponsor, MonthlySponsorStatus, PaymentMode } from '@/lib/types';
import { PhoneInput, phoneForSave } from '@/components/shared/PhoneInput';
import { Checkbox } from '@/components/ui/checkbox';
import { standingStarRow, type OptInPlan } from '@/lib/opt-ins';
import { loadOptInPlans, setStandingStarDay } from '@/lib/opt-ins-store';
import { todayIst } from '@/lib/monthly-sponsors';

interface SponsorOption { id: string; full_name: string }

interface MonthlySponsorFormProps {
  sponsor?: MonthlySponsor | null;
  onSaved: (sponsor: MonthlySponsor) => void;
  onCancel: () => void;
}

const NO_SPONSOR = 'none';
const NO_MODE = 'none';
const PAYMENT_MODES: PaymentMode[] = ['Cash', 'UPI', 'Bank'];

export function MonthlySponsorForm({ sponsor, onSaved, onCancel }: MonthlySponsorFormProps) {
  const { appUser } = useAuth();
  const [sponsorOptions, setSponsorOptions] = useState<SponsorOption[]>([]);
  const [form, setForm] = useState({
    name: sponsor?.name || '',
    phone: sponsor?.phone || '',
    address: sponsor?.address || '',
    payment_mode: (sponsor?.payment_mode || NO_MODE) as string,
    dob: sponsor?.dob || '',
    raasi: sponsor?.raasi ?? null as number | null,
    star: sponsor?.star ?? null as number | null,
    monthly_amount: sponsor?.monthly_amount != null ? String(sponsor.monthly_amount) : '',
    payment_day: sponsor?.payment_day ? String(sponsor.payment_day) : '',
    start_date: sponsor?.start_date || '',
    status: (sponsor?.status || 'active') as MonthlySponsorStatus,
    notes: sponsor?.notes || '',
    sponsor_id: sponsor?.sponsor_id || NO_SPONSOR,
    relationship: sponsor?.relationship || '',
    reminder_recurrence: recurrenceOf(sponsor || {}) as ReminderRecurrence,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [familyDrafts, setFamilyDrafts] = useState<FamilyMemberDraft[]>([]);
  const [confirmInvalid, setConfirmInvalid] = useState(false);
  const [events, setEvents] = useState<EventDraft[]>(() => eventDraftsFrom(sponsor));
  // C15: "Give on star day" — the standing opt-in, changed per month from the dashboard card.
  const [plans, setPlans] = useState<OptInPlan[]>([]);
  const [starDay, setStarDay] = useState(false);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('sponsors').select('id, full_name').is('deleted_at', null).order('full_name');
      setSponsorOptions((data || []) as SponsorOption[]);
    })();
  }, []);

  const sponsorId = sponsor?.id;
  useEffect(() => {
    if (!sponsorId) return;
    loadOptInPlans().then((p) => { setPlans(p); setStarDay(standingStarRow(sponsorId, p)?.active === true); });
  }, [sponsorId]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setConfirmInvalid(false);
  };

  function setStar(star: number | null) {
    setForm((f) => {
      // Fill in the Raasi when the star lies wholly in one.
      const only = star != null ? raasisOfStar(star) : [];
      return { ...f, star, raasi: f.raasi == null && only.length === 1 ? only[0] : f.raasi };
    });
    setConfirmInvalid(false);
  }

  const invalidCombo = !isValidCombination(form.raasi, form.star);
  const starOptions = form.raasi != null ? starsInRaasi(form.raasi) : STARS;

  /** Save the star-day tick after the sponsor row is saved (a failure here does not undo the save). */
  async function saveStarDay(id: string) {
    if (starDay === (standingStarRow(id, plans)?.active === true)) return;
    await setStandingStarDay(id, starDay, plans, todayIst());
  }

  async function save() {
    if (!form.name.trim()) { setError('Name is required.'); return; }
    // Star and events are optional: a sponsor without them simply gets no star-day or event wishes (add them later via Edit).
    if (events.some((e) => e.amount.trim() !== '' && !(Number(e.amount) >= 0))) { setError('Event amounts must be numbers.'); return; }
    const phone = phoneForSave(form.phone);
    if (phone.error) { setError(`Phone / WhatsApp: ${phone.error}.`); return; }
    if (invalidCombo && !confirmInvalid) { setConfirmInvalid(true); return; }
    setBusy(true); setError('');
    const payload = {
      name: form.name.trim(),
      phone: phone.value,
      dob: form.dob || null,
      raasi: form.raasi,
      star: form.star,
      monthly_amount: form.monthly_amount ? Number(form.monthly_amount) : null,
      payment_day: form.payment_day ? Number(form.payment_day) : null,
      start_date: form.start_date || null,
      status: form.status,
      notes: form.notes.trim() || null,
      sponsor_id: form.sponsor_id === NO_SPONSOR ? null : form.sponsor_id,
      relationship: form.sponsor_id === NO_SPONSOR ? null : form.relationship.trim() || null,
      sponsor_events: sponsorEventsFromDrafts(events),
      reminder_recurrence: form.reminder_recurrence,
    };
    // A new sponsor and their family save together in one transaction (migration 00020).
    if (!sponsor) {
      const sponsorRow = { ...payload, address: form.address.trim() || null, payment_mode: form.payment_mode === NO_MODE ? null : form.payment_mode, created_by: appUser?.id || null };
      const { data, error: rpcErr } = await supabase.rpc('create_monthly_sponsor_with_family', {
        p_sponsor: sponsorRow,
        p_members: familyDrafts.map(({ localId: _l, ...m }) => familyMemberRow(m)),
      });
      if (!rpcErr) {
        // The create function predates the reminder setting; save it on the new row.
        const created = data as MonthlySponsor;
        if (form.reminder_recurrence !== 'monthly' && created?.id) {
          await supabase.from('monthly_sponsors').update({ reminder_recurrence: form.reminder_recurrence }).eq('id', created.id);
        }
        if (created?.id) await saveStarDay(created.id);
        setBusy(false); onSaved({ ...created, reminder_recurrence: form.reminder_recurrence } as MonthlySponsor); return;
      }
      if (rpcErr.code !== 'PGRST202' || familyDrafts.length > 0) {
        setBusy(false);
        setError(rpcErr.code === 'PGRST202'
          ? 'Saving with family members needs database migration 00020. Remove the family members to save now, or run the migration.'
          : 'Unable to save. Nothing was saved — please try again.');
        return;
      }
      // Before migration 00020, a sponsor without family members saves as before.
    }
    const run = (p: Record<string, unknown>) => sponsor
      ? supabase.from('monthly_sponsors').update(p).eq('id', sponsor.id).select().single()
      : supabase.from('monthly_sponsors').insert({ ...p, created_by: appUser?.id || null }).select().single();
    const full = { ...payload, address: form.address.trim() || null, payment_mode: form.payment_mode === NO_MODE ? null : form.payment_mode };
    let { data, error: err } = await run(full);
    if (err?.code === 'PGRST204' && /'reminder_recurrence'/.test(err.message)) {
      setBusy(false);
      setError('The monthly reminder setting needs database migration 00034. Run it in the Supabase SQL Editor, then save again.');
      return;
    }
    if (err?.code === 'PGRST204' && /'sponsor_events'/.test(err.message)) {
      setBusy(false);
      setError('Monthly Events need database migration 00026. Run it in the Supabase SQL Editor, then save again.');
      return;
    }
    if (err?.code === 'PGRST204' && /'(address|payment_mode)'/.test(err.message)) {
      // Migration 00012 not applied yet: save without address / payment mode.
      ({ data, error: err } = await run(payload));
    }
    setBusy(false);
    if (err) { setError('Unable to save. Please try again.'); return; }
    if ((data as MonthlySponsor)?.id) await saveStarDay((data as MonthlySponsor).id);
    onSaved(data as MonthlySponsor);
  }

  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="ms-name">Name *</Label>
          <Input id="ms-name" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Full name" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ms-phone">Phone / WhatsApp</Label>
          <PhoneInput id="ms-phone" value={form.phone} onChange={(v) => set('phone', v)} />
        </div>
        <div className="space-y-1.5">
          <Label>Date of Birth</Label>
          <DatePicker value={form.dob} onChange={(v) => set('dob', v)} fromYear={1920} toYear={new Date().getFullYear()} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ms-raasi">Raasi (ராசி)</Label>
          <AstroCombobox id="ms-raasi" items={RAASIS} all={RAASIS} value={form.raasi} onChange={(v) => set('raasi', v)} placeholder="Select Raasi" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ms-star">Natchathiram (நட்சத்திரம்) <span className="text-muted-foreground font-normal">— optional</span></Label>
          <AstroCombobox
            id="ms-star"
            items={starOptions}
            all={STARS}
            value={form.star}
            onChange={setStar}
            placeholder="Select star"
            note={form.raasi != null ? (s) => padamNote(s.index, form.raasi!) : undefined}
          />
        </div>
        {invalidCombo && (
          <div className="sm:col-span-2 flex gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
            <AlertTriangle className="h-4 w-4 text-warning shrink-0 mt-0.5" />
            <span>
              {astroLabel(STARS[form.star!])} is not in {astroLabel(RAASIS[form.raasi!])}. It falls in{' '}
              {raasisOfStar(form.star!).map((r) => astroLabel(RAASIS[r])).join(' / ')}.
              {confirmInvalid && ' Press save again to keep this combination anyway.'}
            </span>
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="ms-amount">Monthly amount (₹)</Label>
          <Input id="ms-amount" type="number" min="0" inputMode="numeric" value={form.monthly_amount} onChange={(e) => set('monthly_amount', e.target.value)} placeholder="e.g. 1000" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ms-day">Payment day of month</Label>
          <Input id="ms-day" type="number" min="1" max="31" inputMode="numeric" value={form.payment_day} onChange={(e) => set('payment_day', e.target.value)} placeholder="Optional, 1–31" />
        </div>
        <div className="space-y-1.5">
          <Label>Monthly reminder</Label>
          <Select value={form.reminder_recurrence} onValueChange={(v) => set('reminder_recurrence', v as ReminderRecurrence)}>
            <SelectTrigger aria-label="Monthly reminder"><SelectValue /></SelectTrigger>
            <SelectContent>
              {RECURRENCE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.icon} {o.en} · {o.ta}</SelectItem>)}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            {form.reminder_recurrence === 'monthly'
              ? 'Reminded every month on the payment day (the 1st if not set).'
              : 'Reminded every month before this date, from the Star Calendar.'}
          </p>
        </div>
        <div className="space-y-1.5">
          <Label>Preferred payment mode</Label>
          <Select value={form.payment_mode} onValueChange={(v) => set('payment_mode', v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_MODE}>Not set</SelectItem>
              {PAYMENT_MODES.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Start date</Label>
          <DatePicker value={form.start_date} onChange={(v) => set('start_date', v)} fromYear={2000} toYear={new Date().getFullYear() + 1} />
        </div>
        <div className="sm:col-span-2 flex items-start gap-2">
          <Checkbox id="ms-star-day" checked={starDay} onCheckedChange={(v) => setStarDay(v === true)} disabled={form.star == null && !starDay} />
          <Label htmlFor="ms-star-day" className="font-normal leading-snug">
            Give on star day · நட்சத்திர நாளில் நன்கொடை
            <span className="block text-xs text-muted-foreground">{form.star == null ? 'Choose a Natchathiram first.' : 'Shown every month under "Star days this week"; change a single month from that card.'}</span>
          </Label>
        </div>
        <div className="sm:col-span-2">
          <SponsorEventsPicker value={events} onChange={(v) => { setEvents(v); setError(''); }} monthlyAmount={form.monthly_amount} />
        </div>
        <div className="space-y-1.5">
          <Label>Status</Label>
          <Select value={form.status} onValueChange={(v) => set('status', v as MonthlySponsorStatus)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(MONTHLY_STATUS_LABELS) as MonthlySponsorStatus[]).map((s) => (
                <SelectItem key={s} value={s}>{MONTHLY_STATUS_LABELS[s]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Related sponsor (optional)</Label>
          <Select value={form.sponsor_id} onValueChange={(v) => set('sponsor_id', v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_SPONSOR}>None</SelectItem>
              {sponsorOptions.map((s) => <SelectItem key={s.id} value={s.id}>{s.full_name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {form.sponsor_id !== NO_SPONSOR && (
          <div className="space-y-1.5">
            <Label htmlFor="ms-rel">Relationship to sponsor</Label>
            <Input id="ms-rel" value={form.relationship} onChange={(e) => set('relationship', e.target.value)} placeholder="e.g. Son, Daughter" />
          </div>
        )}
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="ms-address">Address</Label>
          <Textarea id="ms-address" value={form.address} onChange={(e) => set('address', e.target.value)} rows={2} placeholder="Address (optional)" />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="ms-notes">Notes</Label>
          <Textarea id="ms-notes" value={form.notes} onChange={(e) => set('notes', e.target.value)} rows={2} placeholder="Any notes..." />
        </div>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {sponsor
        ? <FamilyMembersSection monthlySponsorId={sponsor.id} />
        : <FamilyMembersSection drafts={familyDrafts} onDraftsChange={setFamilyDrafts} />}

      <div className="flex gap-3">
        <Button onClick={save} disabled={busy}>
          <Save className="h-4 w-4 mr-2" />{busy ? 'Saving...' : confirmInvalid ? 'Save anyway' : sponsor ? 'Save Changes' : 'Add Monthly Sponsor'}
        </Button>
        <Button variant="outline" onClick={onCancel}><X className="h-4 w-4 mr-2" />Cancel</Button>
      </div>
    </div>
  );
}

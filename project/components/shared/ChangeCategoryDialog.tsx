'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { OccasionForm } from '@/components/shared/OccasionForm';
import { AstroCombobox } from '@/components/monthly/AstroCombobox';
import { supabase } from '@/lib/supabase/client';
import { useOccasionTypes } from '@/lib/use-occasion-types';
import { donationCategoryOfType, occasionCategory, occasionKeyOf } from '@/lib/occasion-details';
import { occasionDateLine } from '@/lib/occasion-text';
import { RECURRENCE_OPTIONS, recurrenceOf, type ReminderRecurrence } from '@/lib/monthly-reminders';
import { STARS } from '@/lib/natchathiram';
import { standingStarRow, type OptInPlan } from '@/lib/opt-ins';
import { loadOptInPlans, setStandingStarDay } from '@/lib/opt-ins-store';
import { todayIst } from '@/lib/monthly-sponsors';
import { notifyDrawerDataChanged } from '@/lib/drawer-store';
import { refreshReminders } from '@/lib/sponsor-actions-store';
import { ACTION_LABELS, actionError, type SponsorKind } from '@/lib/sponsor-move';
import { cn } from '@/lib/utils';
import type { MonthlySponsor, SpecialOccasion, Sponsor } from '@/lib/types';

interface ChangeCategoryDialogProps {
  target: { kind: SponsorKind; id: string } | null;
  onOpenChange: (open: boolean) => void;
  /** Monthly: the person should be in Sponsors instead (Birthday, Anniversary, …). */
  onMoveInstead?: () => void;
  onChanged?: () => void;
}

export function ChangeCategoryDialog({ target, onOpenChange, onMoveInstead, onChanged }: ChangeCategoryDialogProps) {
  return (
    <Dialog open={!!target} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{ACTION_LABELS.category}</DialogTitle>
          <DialogDescription>
            {target?.kind === 'monthly'
              ? 'The monthly day this sponsor gives on. Future reminders follow the change; past donations keep their category.'
              : 'Pick the event and its new category. Tabs, counts, upcoming dates and future reminders follow the change; past donations keep their category.'}
          </DialogDescription>
        </DialogHeader>
        {target?.kind === 'sponsor' && <SponsorEventCategory key={target.id} id={target.id} onDone={() => { onOpenChange(false); onChanged?.(); }} onCancel={() => onOpenChange(false)} />}
        {target?.kind === 'monthly' && (
          <MonthlyDayCategory key={target.id} id={target.id} onDone={() => { onOpenChange(false); onChanged?.(); }} onCancel={() => onOpenChange(false)}
            onMoveInstead={onMoveInstead ? () => { onOpenChange(false); onMoveInstead(); } : undefined} />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Sponsors: one of their events gets another type from the occasion type list (Settings → Occasion types). */
function SponsorEventCategory({ id, onDone, onCancel }: { id: string; onDone: () => void; onCancel: () => void }) {
  const types = useOccasionTypes();
  const [sponsor, setSponsor] = useState<Sponsor | null>(null);
  const [events, setEvents] = useState<SpecialOccasion[] | null>(null);
  const [eventId, setEventId] = useState<string>('');
  const [typeKey, setTypeKey] = useState<string>('');

  useEffect(() => {
    (async () => {
      const [s, o] = await Promise.all([
        supabase.from('sponsors').select('*').eq('id', id).single(),
        supabase.from('special_occasions').select('*').eq('sponsor_id', id).eq('active', true).order('occasion_date'),
      ]);
      setSponsor((s.data || null) as Sponsor | null);
      const list = (o.data || []) as SpecialOccasion[];
      setEvents(list);
      if (list.length === 1) setEventId(list[0].id);
    })();
  }, [id]);

  const chosen = events?.find((e) => e.id === eventId) || null;
  const activeTypes = types.filter((t) => t.is_active !== false);
  const typeName = (key: string) => { const t = types.find((x) => x.key === key); return t ? `${t.icon} ${t.name_en} · ${t.name_ta}` : key; };

  async function saved(o: SpecialOccasion) {
    if (!sponsor) return;
    const newType = types.find((t) => t.key === typeKey);
    const next = donationCategoryOfType(typeKey, newType?.category);
    const before = chosen ? donationCategoryOfType(occasionKeyOf(chosen), occasionCategory(chosen)) : null;
    // The sponsor's own category follows when it was this event's (or they have just this one event).
    if (sponsor.sponsor_category !== 'Monthly' && (!sponsor.sponsor_category || sponsor.sponsor_category === before || (events?.length || 0) <= 1)) {
      await supabase.from('sponsors').update({ sponsor_category: next }).eq('id', sponsor.id);
    }
    await refreshReminders();
    notifyDrawerDataChanged();
    toast.success(`${o.person_name || sponsor.full_name}: now ${newType?.name_en || typeKey}.`);
    onDone();
  }

  if (!sponsor || !events) return <p className="text-sm text-muted-foreground py-6 text-center">Loading…</p>;

  return (
    <div className="space-y-4 min-w-0">
      {events.length > 1 && (
        <div className="space-y-1.5">
          <Label>Which event? · எந்த நிகழ்வு?</Label>
          <div className="grid gap-1.5">
            {events.map((e) => (
              <button key={e.id} type="button" onClick={() => { setEventId(e.id); setTypeKey(''); }} aria-pressed={eventId === e.id}
                className={cn('min-h-11 rounded-lg border px-3 py-2 text-left text-sm transition-colors', eventId === e.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50')}>
                <div className="font-medium break-words">{typeName(occasionKeyOf(e))}</div>
                <div className="text-xs text-muted-foreground break-words">{e.person_name}{` · ${occasionDateLine(e)}`}</div>
              </button>
            ))}
          </div>
        </div>
      )}
      {events.length === 0 && <p className="text-sm text-muted-foreground">{sponsor.full_name} has no events yet. Pick a category to add one.</p>}
      {(events.length === 0 || chosen) && (
        <div className="space-y-1.5">
          <Label>
            {chosen ? <span className="inline-flex flex-wrap items-center gap-1.5">{typeName(occasionKeyOf(chosen))} <ArrowRight className="h-3.5 w-3.5" /> New category · புதிய வகை</span> : 'Category · வகை'}
          </Label>
          <Select value={typeKey || undefined} onValueChange={setTypeKey}>
            <SelectTrigger className="h-11" aria-label="New category"><SelectValue placeholder="Choose a category" /></SelectTrigger>
            <SelectContent>
              {activeTypes.filter((t) => !chosen || t.key !== occasionKeyOf(chosen)).map((t) => (
                <SelectItem key={t.key} value={t.key}>{t.icon} {t.name_en} · {t.name_ta}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {typeKey && (
        <div className="rounded-lg border border-border p-3">
          <p className="text-xs text-muted-foreground mb-3">Check the details this category needs (date, star, person…), then save. The same event is updated.</p>
          <OccasionForm
            key={`${eventId}-${typeKey}`}
            sponsorId={sponsor.id}
            occasion={chosen ? { ...chosen, occasion_type_key: typeKey } : undefined}
            initialTypeKey={typeKey}
            defaultPersonName={sponsor.full_name}
            sponsorPhone={sponsor.whatsapp || sponsor.phone}
            sponsorDob={sponsor.dob}
            onSaved={saved}
            onCancel={onCancel}
          />
        </div>
      )}
      {!typeKey && (
        <div className="flex justify-end"><Button variant="outline" className="h-11" onClick={onCancel}>{ACTION_LABELS.cancel}</Button></div>
      )}
    </div>
  );
}

/** Monthly Sponsors: the monthly day they give on (date / Amavasai / Pournami) and the star-day opt-in. */
function MonthlyDayCategory({ id, onDone, onCancel, onMoveInstead }: { id: string; onDone: () => void; onCancel: () => void; onMoveInstead?: () => void }) {
  const [row, setRow] = useState<MonthlySponsor | null>(null);
  const [recurrence, setRecurrence] = useState<ReminderRecurrence>('monthly');
  const [day, setDay] = useState('');
  const [star, setStar] = useState<number | null>(null);
  const [plans, setPlans] = useState<OptInPlan[]>([]);
  const [starDay, setStarDay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      const [{ data }, p] = await Promise.all([supabase.from('monthly_sponsors').select('*').eq('id', id).single(), loadOptInPlans()]);
      const m = data as MonthlySponsor | null;
      setRow(m);
      if (m) { setRecurrence(recurrenceOf(m)); setDay(m.payment_day ? String(m.payment_day) : ''); setStar(m.star); }
      setPlans(p);
      setStarDay(standingStarRow(id, p)?.active === true);
    })();
  }, [id]);

  const wasStarDay = useMemo(() => standingStarRow(id, plans)?.active === true, [id, plans]);

  async function save() {
    if (!row) return;
    if (recurrence === 'monthly' && day && !(Number(day) >= 1 && Number(day) <= 31)) { setError('Payment day must be 1–31.'); return; }
    if (starDay && star == null) { setError('Star day needs the Natchathiram.'); return; }
    setBusy(true); setError('');
    const { error: err } = await supabase.from('monthly_sponsors').update({
      reminder_recurrence: recurrence,
      payment_day: recurrence === 'monthly' ? (day ? Number(day) : null) : row.payment_day,
      star,
    }).eq('id', row.id);
    if (err) { setBusy(false); setError(actionError(err)); return; }
    if (starDay !== wasStarDay) await setStandingStarDay(row.id, starDay, plans, todayIst());
    await refreshReminders();
    setBusy(false);
    notifyDrawerDataChanged();
    toast.success(`${row.name}: ${RECURRENCE_OPTIONS.find((o) => o.value === recurrence)?.en}${starDay ? ' + star day' : ''}.`);
    onDone();
  }

  if (!row) return <p className="text-sm text-muted-foreground py-6 text-center">Loading…</p>;

  return (
    <div className="space-y-4 min-w-0">
      <div className="space-y-1.5">
        <Label>Gives on · வழங்கும் நாள்</Label>
        <div className="grid gap-1.5">
          {RECURRENCE_OPTIONS.map((o) => (
            <button key={o.value} type="button" onClick={() => { setRecurrence(o.value); setError(''); }} aria-pressed={recurrence === o.value}
              className={cn('min-h-11 rounded-lg border px-3 py-2 text-left text-sm transition-colors', recurrence === o.value ? 'border-primary bg-primary/5 font-medium' : 'border-border hover:bg-muted/50')}>
              {o.icon} {o.en} · {o.ta}
            </button>
          ))}
        </div>
      </div>
      {recurrence === 'monthly' && (
        <div className="space-y-1.5">
          <Label htmlFor="cc-day">Payment day · தேதி</Label>
          <Input id="cc-day" className="h-11" type="number" min="1" max="31" inputMode="numeric" value={day} onChange={(e) => setDay(e.target.value)} placeholder="1–31 (the 1st if empty)" />
        </div>
      )}
      <div className="space-y-2">
        <div className="flex items-start gap-2">
          <Checkbox id="cc-star-day" className="mt-0.5 h-5 w-5" checked={starDay} onCheckedChange={(v) => { setStarDay(v === true); setError(''); }} />
          <Label htmlFor="cc-star-day" className="font-normal leading-snug">Also give on star day · நட்சத்திர நாளில் நன்கொடை</Label>
        </div>
        {(starDay || star != null) && (
          <div className="space-y-1.5">
            <Label htmlFor="cc-star">Natchathiram · நட்சத்திரம்</Label>
            <AstroCombobox id="cc-star" items={STARS} all={STARS} value={star} onChange={setStar} placeholder="Select star" />
          </div>
        )}
      </div>
      {onMoveInstead && (
        <p className="text-xs text-muted-foreground">
          Birthday, Wedding Anniversary, Memorial or another event?{' '}
          <button type="button" className="text-primary underline underline-offset-2" onClick={onMoveInstead}>{ACTION_LABELS.toSponsors}</button>
        </p>
      )}
      {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
      <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
        <Button variant="outline" className="h-11" disabled={busy} onClick={onCancel}>{ACTION_LABELS.cancel}</Button>
        <Button className="h-11" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save · சேமி'}</Button>
      </div>
    </div>
  );
}

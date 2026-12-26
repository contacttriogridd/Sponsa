'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Check, Archive } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AstroCombobox } from '@/components/monthly/AstroCombobox';
import { PhoneInput, phoneForSave } from '@/components/shared/PhoneInput';
import { RAASIS, STARS } from '@/lib/natchathiram';
import { RECURRENCE_OPTIONS } from '@/lib/monthly-reminders';
import { CATEGORY_META, DONATION_CATEGORIES } from '@/lib/donations';
import { displayPhone } from '@/lib/phone';
import { notifyDrawerDataChanged } from '@/lib/drawer-store';
import {
  ACTION_LABELS, KIND_LABELS, missingForMove, moveDetailsPayload, otherKind, parseMoveAmount,
  type MoveDetails, type SponsorKind,
} from '@/lib/sponsor-move';
import { loadMoveContext, moveSponsor, type MoveContext, type MoveResult } from '@/lib/sponsor-actions-store';

interface MoveSponsorDialogProps {
  /** The list the person is in now, and their record id; null closes the window. */
  target: { from: SponsorKind; id: string } | null;
  onOpenChange: (open: boolean) => void;
  onMoved?: (result: MoveResult) => void;
}

const NONE = 'none';

/**
 * "Move sponsor" window (26 Dec 2026): name, phone, current → new list, the fields the new
 * list needs, what is carried over and what is kept (restored on a move back), and a
 * warning when the number is already in the other list. One database transaction.
 */
export function MoveSponsorDialog({ target, onOpenChange, onMoved }: MoveSponsorDialogProps) {
  const [ctx, setCtx] = useState<MoveContext | null>(null);
  const [details, setDetails] = useState<MoveDetails>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    setCtx(null); setError(''); setBusy(false);
    loadMoveContext(target.from, target.id)
      .then((c) => { if (!cancelled) { setCtx(c); setDetails(c.prefill); } })
      .catch((e: Error) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [target]);

  const set = <K extends keyof MoveDetails>(k: K, v: MoveDetails[K]) => { setDetails((d) => ({ ...d, [k]: v })); setError(''); };
  const to = target ? otherKind(target.from) : 'monthly';
  const missing = useMemo(() => (ctx ? missingForMove(ctx.from, ctx.phone, details, ctx.existing) : []), [ctx, details]);

  async function confirm() {
    if (!ctx || !target) return;
    const amount = parseMoveAmount(details.amount);
    if (amount.error) { setError(amount.error); return; }
    if (target.from === 'monthly' && details.whatsapp) {
      const wa = phoneForSave(details.whatsapp);
      if (wa.error) { setError(`Mobile (WhatsApp): ${wa.error}.`); return; }
    }
    if (details.payment_day && !(Number(details.payment_day) >= 1 && Number(details.payment_day) <= 31)) { setError('Payment day must be 1–31.'); return; }
    if (missing.length) { setError(`Fill in: ${missing.join(', ')}.`); return; }
    setBusy(true); setError('');
    const payload = moveDetailsPayload(target.from, {
      ...details,
      whatsapp: details.whatsapp ? phoneForSave(details.whatsapp).value || '' : '',
    }, ctx.plan);
    try {
      const result = await moveSponsor(target.from, target.id, payload);
      toast.success(`${ctx.name} moved to ${to === 'monthly' ? 'Monthly Sponsors' : 'Sponsors'}${result.reused ? ' (earlier details restored)' : ''}.`);
      notifyDrawerDataChanged();
      onOpenChange(false);
      onMoved?.(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!target} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Move sponsor · நன்கொடையாளரை மாற்று</DialogTitle>
          <DialogDescription>Donations, family members, reminders and messages stay with this person. Past donations keep the type they were recorded under, so reports do not change.</DialogDescription>
        </DialogHeader>

        {!ctx ? (
          error ? <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p> : <p className="text-sm text-muted-foreground py-6 text-center">Loading…</p>
        ) : (
          <div className="space-y-4 min-w-0">
            <div className="rounded-lg border border-border p-3 space-y-1.5">
              <div className="font-semibold break-words">{ctx.name}</div>
              <div className="text-sm text-muted-foreground">{ctx.phone ? displayPhone(ctx.phone) : 'No phone number'}</div>
              <div className="flex flex-wrap items-center gap-2 text-sm pt-1">
                <span className="rounded-md bg-muted px-2 py-1">{KIND_LABELS[ctx.from]}</span>
                <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
                <span className="rounded-md bg-primary/10 text-primary px-2 py-1 font-medium">{KIND_LABELS[to]}</span>
              </div>
              {ctx.existing && (
                <p className="text-xs text-muted-foreground pt-1">Their earlier {to === 'monthly' ? 'Monthly Sponsors' : 'Sponsors'} record is used again, with everything it had.</p>
              )}
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Details for {to === 'monthly' ? 'Monthly Sponsors' : 'Sponsors'} · விவரங்கள்</h3>
              {to === 'sponsor' && (
                <>
                  {!ctx.phone && !ctx.existing?.phone && (
                    <div className="space-y-1.5">
                      <Label htmlFor="mv-wa">Mobile (WhatsApp) · கைபேசி <span className="text-destructive">*</span></Label>
                      <PhoneInput id="mv-wa" value={details.whatsapp || ''} onChange={(v) => set('whatsapp', v)} />
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label>Category · வகை {!ctx.existing?.category || ctx.existing.category === 'Monthly' ? <span className="text-destructive">*</span> : null}</Label>
                    <Select value={details.sponsor_category || NONE} onValueChange={(v) => set('sponsor_category', v === NONE ? '' : v)}>
                      <SelectTrigger className="h-11" aria-label="Category"><SelectValue placeholder="Choose a category" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>Choose a category</SelectItem>
                        {DONATION_CATEGORIES.filter((c) => c !== 'Monthly').map((c) => (
                          <SelectItem key={c} value={c}>{CATEGORY_META[c].icon} {c} · {CATEGORY_META[c].ta}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">Add the event date (birthday, anniversary…) later with Change category or Edit.</p>
                  </div>
                </>
              )}
              {to === 'monthly' && (
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="mv-star">Natchathiram · நட்சத்திரம்</Label>
                    <AstroCombobox id="mv-star" items={STARS} all={STARS} value={details.star ?? null} onChange={(v) => set('star', v)} placeholder="Optional" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="mv-raasi">Raasi · ராசி</Label>
                    <AstroCombobox id="mv-raasi" items={RAASIS} all={RAASIS} value={details.raasi ?? null} onChange={(v) => set('raasi', v)} placeholder="Optional" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Monthly reminder · நினைவூட்டல்</Label>
                    <Select value={details.reminder_recurrence || 'monthly'} onValueChange={(v) => set('reminder_recurrence', v)}>
                      <SelectTrigger className="h-11" aria-label="Monthly reminder"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {RECURRENCE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.icon} {o.en} · {o.ta}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="mv-day">Payment day · தேதி</Label>
                    <Input id="mv-day" className="h-11" type="number" min="1" max="31" inputMode="numeric" value={details.payment_day || ''} onChange={(e) => set('payment_day', e.target.value)} placeholder="Optional, 1–31" />
                  </div>
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="mv-amount">Amount (₹) · தொகை <span className="text-muted-foreground font-normal">— optional</span></Label>
                <Input id="mv-amount" className="h-11" type="number" min="0" inputMode="numeric" value={details.amount || ''} onChange={(e) => set('amount', e.target.value)} placeholder="Amount not set" />
              </div>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Carried over · மாற்றப்படுபவை</h3>
              <ul className="flex flex-wrap gap-1.5">
                {ctx.plan.carried.map((c) => <li key={c} className="inline-flex items-center gap-1 rounded-md bg-success/10 text-success px-2 py-1 text-xs"><Check className="h-3 w-3" />{c}</li>)}
              </ul>
            </div>

            {ctx.plan.kept.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Kept, not used in {to === 'monthly' ? 'Monthly Sponsors' : 'Sponsors'} · சேமிக்கப்படுபவை</h3>
                <ul className="space-y-1 text-sm">
                  {ctx.plan.kept.map((k) => <li key={k} className="flex gap-2 break-words"><Archive className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />{k}</li>)}
                </ul>
                <p className="text-xs text-muted-foreground">Stored with their record and restored if they are moved back. Their reminders pause until then.</p>
              </div>
            )}

            {ctx.duplicates.length > 0 && (
              <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm space-y-1.5">
                <div className="flex items-center gap-2 font-medium"><AlertTriangle className="h-4 w-4 text-warning shrink-0" />Same phone number already in {to === 'monthly' ? 'Monthly Sponsors' : 'Sponsors'}</div>
                <ul className="space-y-0.5">
                  {ctx.duplicates.map((d) => <li key={d.id} className="break-words">{d.name} · {d.phones.filter(Boolean).map((p) => displayPhone(p)).join(' / ')}</li>)}
                </ul>
                <p className="text-xs text-muted-foreground">Family members can share one number, so this is not blocked or merged. Cancel, or Move anyway.</p>
              </div>
            )}

            {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}

            <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
              <Button variant="outline" className="h-11" disabled={busy} onClick={() => onOpenChange(false)}>{ACTION_LABELS.cancel}</Button>
              <Button className="h-11" disabled={busy} onClick={confirm}>
                {busy ? 'Moving…' : ctx.duplicates.length ? ACTION_LABELS.moveAnyway : ACTION_LABELS.move}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

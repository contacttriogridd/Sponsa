'use client';

import { useEffect, useState } from 'react';
import { IndianRupee, MessageCircle, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { RecordDonationDialog, type DonationPreset } from '@/components/shared/RecordDonationDialog';
import { useAuth } from '@/lib/auth-context';
import { amountLabel } from '@/lib/amount';
import { normalizePhone } from '@/lib/phone';
import { shortDay } from '@/lib/observances';
import { DAY_STATUS_META, visibleNames, type DayStatus } from '@/lib/day-sponsors';
import { loadRequestContext, type RequestContext } from '@/lib/monthly-requests-store';
import { ensureDayReminder, loadContact, markDueSent, type DayTarget } from '@/lib/reminders-due-store';
import { donationPresetFor, reminderMessage } from '@/lib/reminder-actions';
import { channelFor, sendReminder } from '@/lib/reminder-sender';
import { openMonthlySponsorDrawer, openSponsorDrawer } from '@/lib/drawer-store';
import { cn } from '@/lib/utils';

export interface DayName {
  id: string;
  kind: 'monthly' | 'regular';
  name: string;
  status: DayStatus;
  amount?: number | null;
  /** Whose day it is, when not the sponsor (e.g. a child's birthday). */
  beneficiaryName?: string | null;
  occasionId?: string | null;
  beneficiaryMemberId?: string | null;
  beneficiaryRelation?: string | null;
  /** Overrides the card's reason (mixed lists, e.g. birthdays). */
  reasonKey?: string;
  reasonLabel?: string;
  date?: string;
}

interface Props {
  names: DayName[];
  date: string;
  reasonKey: string;
  reasonLabel: string;
  observanceId?: string | null;
  onChanged?: () => void;
  empty?: string;
  /** Every name, no "+N more" (dashboard Amavasai & Pournami card). */
  showAll?: boolean;
}

/**
 * Sponsor names for one day card: the first five, then "+N more" (expands),
 * each with Pending / Sent / Received. Tapping a name: Open sponsor,
 * Send reminder, Record donation.
 */
export function DaySponsorNames({ names, date, reasonKey, reasonLabel, observanceId, onChanged, empty = 'No sponsors for this day.', showAll = false }: Props) {
  const { appUser } = useAuth();
  const canSend = appUser?.role === 'admin' || appUser?.role === 'collector';
  const [expanded, setExpanded] = useState(false);
  const [picked, setPicked] = useState<DayName | null>(null);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState<DonationPreset | null>(null);
  const [ctx, setCtx] = useState<RequestContext | null>(null);
  const { shown, more } = visibleNames(names, expanded || showAll);
  // Templates and send mode, loaded when a name is tapped (so the WhatsApp tab can open straight from the click).
  useEffect(() => { if (picked && !ctx) loadRequestContext().then(setCtx).catch(() => null); }, [picked, ctx]);

  if (!names.length) return <p className="mt-2 text-xs text-muted-foreground">{empty}</p>;

  const target = (n: DayName): DayTarget => ({
    ownerId: n.id, kind: n.kind, date: n.date || date, reasonKey: n.reasonKey || reasonKey, reasonLabel: n.reasonLabel || reasonLabel, observanceId,
    occasionId: n.occasionId, beneficiaryName: n.beneficiaryName, beneficiaryMemberId: n.beneficiaryMemberId, beneficiaryRelation: n.beneficiaryRelation,
  });

  async function prepare(n: DayName) {
    const [contact, { row, error }] = await Promise.all([loadContact(n.id, n.kind), ensureDayReminder(target(n), n.amount ?? null)]);
    if (error || !row || !contact) { toast.error(error || 'Could not load this sponsor. Is migration 00036 applied?'); return null; }
    return { contact, row };
  }

  async function send(n: DayName) {
    if (!ctx) return;
    const kind = channelFor(ctx.sendMode);
    // Opened now, from the tap: browsers block WhatsApp tabs opened after waiting.
    const win = kind === 'link' ? window.open('', '_blank') : null;
    setBusy(true);
    try {
      const got = await prepare(n);
      if (!got) { win?.close(); return; }
      const { contact, row } = got;
      if (!normalizePhone(contact.phone)) { win?.close(); toast.error(`${contact.name}: no valid phone number`); return; }
      const message = reminderMessage(row, contact, ctx);
      const r = await sendReminder(kind, contact.phone!, message, win);
      if (!r.ok) { win?.close(); toast.error(r.notConfigured ? 'The WhatsApp API is not configured (Settings → WhatsApp).' : `${contact.name}: ${r.error}`); return; }
      const err = await markDueSent(row, contact, { id: appUser?.id, name: appUser?.full_name || appUser?.email }, { channel: r.channel, language: ctx.defaultLanguage, message });
      if (err) toast.error(err); else toast.success(`${contact.name}: reminder sent`);
      setPicked(null);
      onChanged?.();
    } finally { setBusy(false); }
  }

  async function record(n: DayName) {
    setBusy(true);
    try {
      const got = await prepare(n);
      if (!got) return;
      setPicked(null);
      setRecording(donationPresetFor(got.row, got.contact));
    } finally { setBusy(false); }
  }

  const open = (n: DayName) => { setPicked(null); if (n.kind === 'monthly') openMonthlySponsorDrawer(n.id); else openSponsorDrawer(n.id); };

  return (
    <>
      <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={`Sponsors on ${shortDay(date)}`}>
        {shown.map((n) => (
          <li key={`${n.id}-${n.beneficiaryName || ''}`}>
            <button type="button" onClick={() => setPicked(n)} title={DAY_STATUS_META[n.status].label}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-xs font-medium hover:border-primary hover:text-primary text-left break-words max-w-full">
              <span className={cn('h-2 w-2 shrink-0 rounded-full', DAY_STATUS_META[n.status].dot)} aria-hidden />
              <span className="min-w-0">{n.name}{n.beneficiaryName && n.beneficiaryName !== n.name ? ` — ${n.beneficiaryName}` : ''}</span>
              <span className="sr-only">({DAY_STATUS_META[n.status].label})</span>
            </button>
          </li>
        ))}
        {more > 0 && (
          <li><button type="button" onClick={() => setExpanded(true)} className="rounded-full px-2.5 py-1 text-xs text-primary hover:underline">+{more} more</button></li>
        )}
        {expanded && !showAll && names.length > 5 && (
          <li><button type="button" onClick={() => setExpanded(false)} className="rounded-full px-2.5 py-1 text-xs text-muted-foreground hover:underline">Show less</button></li>
        )}
      </ul>

      <Dialog open={!!picked} onOpenChange={(o) => { if (!o) setPicked(null); }}>
        <DialogContent className="max-w-sm">
          {picked && (
            <>
              <DialogHeader>
                <DialogTitle className="break-words">{picked.name}</DialogTitle>
              </DialogHeader>
              <div className="text-sm text-muted-foreground space-y-1">
                <div className="break-words">{reasonLabel} · {shortDay(date)}{picked.beneficiaryName && picked.beneficiaryName !== picked.name ? ` — for ${picked.beneficiaryName}` : ''}</div>
                <div className="flex items-center gap-2">
                  <span className={cn('h-2 w-2 rounded-full', DAY_STATUS_META[picked.status].dot)} />
                  {DAY_STATUS_META[picked.status].label} · {DAY_STATUS_META[picked.status].ta}
                  {picked.amount != null && <span className="ml-auto">{amountLabel(picked.amount)}</span>}
                </div>
              </div>
              <div className="grid gap-2 pt-2">
                {canSend && picked.status !== 'received' && (
                  <Button onClick={() => send(picked)} disabled={busy || !ctx}><MessageCircle className="h-4 w-4 mr-2" />{busy ? 'Please wait…' : picked.status === 'sent' ? 'Send reminder again' : 'Send reminder'}</Button>
                )}
                {canSend && (
                  <Button variant="outline" onClick={() => record(picked)} disabled={busy}><IndianRupee className="h-4 w-4 mr-2" />Record donation</Button>
                )}
                <Button variant="ghost" onClick={() => open(picked)}><UserRound className="h-4 w-4 mr-2" />Open sponsor</Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {recording && (
        <RecordDonationDialog open={!!recording} onOpenChange={(o) => { if (!o) setRecording(null); }} preset={recording} onSaved={() => { setRecording(null); onChanged?.(); }} />
      )}
    </>
  );
}


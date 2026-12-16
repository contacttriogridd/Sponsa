'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BellRing, CheckCircle2, IndianRupee, MessageCircle, MoreVertical, SkipForward } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { RecordDonationDialog, type DonationPreset } from '@/components/shared/RecordDonationDialog';
import { useAuth } from '@/lib/auth-context';
import { amountLabel } from '@/lib/amount';
import { displayPhone } from '@/lib/phone';
import { shortDay } from '@/lib/observances';
import { todayIst } from '@/lib/monthly-sponsors';
import { monthName } from '@/lib/monthly-request';
import { loadRequestContext, type RequestContext } from '@/lib/monthly-requests-store';
import { duePanelView, groupDue, type DueItem, type DuePanelOptions } from '@/lib/reminders-due';
import { ensureDueReminders, loadDuePanel, markDueSent, markDueSkipped, type DueContactFull, type DuePanelData } from '@/lib/reminders-due-store';
import { donationPresetFor, reasonTitle, reminderMessage } from '@/lib/reminder-actions';
import { channelFor, sendReminder } from '@/lib/reminder-sender';
import { dueLabel } from '@/lib/monthly-reminders';
import { openMonthlySponsorDrawer, openSponsorDrawer, useDrawerDataChanged } from '@/lib/drawer-store';
import { cn } from '@/lib/utils';

type Item = DueItem<DueContactFull>;

/**
 * Dashboard "Reminders Due": made automatically every day from sponsorship
 * plans and occasions (no duplicates). Overdue / Today / This week, each with
 * one-tap Send, Mark sent, Skip and Record donation; "Send all due" steps
 * through them. Sent, received and skipped ones don't show again.
 */
export function DueRemindersPanel({ showOverdue = true, showSendAll = true, monthlyOnly = false }: Partial<DuePanelOptions> = {}) {
  const { appUser } = useAuth();
  const by = { id: appUser?.id, name: appUser?.full_name || appUser?.email };
  const canSend = appUser?.role === 'admin' || appUser?.role === 'collector';
  const today = todayIst();
  const [data, setData] = useState<DuePanelData | null>(null);
  const [ctx, setCtx] = useState<RequestContext | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [queue, setQueue] = useState<Item[] | null>(null);
  const [step, setStep] = useState(0);
  const [recording, setRecording] = useState<DonationPreset | null>(null);

  const load = useCallback(async (force = false) => {
    await ensureDueReminders(today, force).catch(() => false);
    const [panel, c] = await Promise.all([loadDuePanel(today), loadRequestContext()]);
    setData(panel);
    setCtx(c);
  }, [today]);
  useEffect(() => { load(); }, [load]);
  const refresh = useCallback(() => { load(); }, [load]);
  useDrawerDataChanged(refresh);

  // Overdue and "Send all due" are monthly sponsor plans only; the dashboard hides both (lib/dashboard-sections),
  // and the Monthly Sponsors page shows only monthly dues (monthlyOnly).
  const groups = useMemo(() => duePanelView(data?.ready ? groupDue(data.rows, data.contacts, today, data.lunarDays, data.leadDays) : { overdue: [], today: [], week: [] }, { showOverdue, showSendAll, monthlyOnly }), [data, today, showOverdue, showSendAll, monthlyOnly]);
  const all = useMemo(() => [...groups.overdue, ...groups.today, ...groups.week], [groups]);
  const sendable = groups.sendAll;
  const kind = ctx ? channelFor(ctx.sendMode) : 'link';

  if (!data) return null;
  if (!data.ready) {
    return appUser?.role === 'admin'
      ? <Card className="p-4 text-sm text-muted-foreground">Reminders Due needs database migration 00036. Run it in the Supabase SQL Editor, then reload.</Card>
      : null;
  }

  async function send(i: Item, forceLink = false): Promise<boolean> {
    if (!ctx || !i.phone || !i.validPhone) return false;
    const message = reminderMessage(i.row, i.contact, ctx);
    const channel = forceLink ? 'link' : kind;
    setBusy(i.row.id);
    const r = await sendReminder(channel, i.phone, message);
    if (!r.ok) {
      setBusy(null);
      if (r.notConfigured) toast.error('The WhatsApp API is not configured.', { action: { label: 'Open WhatsApp', onClick: () => { send(i, true); } } });
      else toast.error(`${i.contact.name}: ${r.error}`);
      return false;
    }
    const err = await markDueSent(i.row, i.contact, by, { channel: r.channel, language: ctx.defaultLanguage, message });
    setBusy(null);
    if (err) { toast.error(err); return false; }
    toast.success(`${i.contact.name}: reminder sent`);
    return true;
  }

  async function markSent(i: Item) {
    const err = await markDueSent(i.row, i.contact, by, { channel: 'manual' });
    if (err) toast.error(err); else toast.success(`${i.contact.name}: marked sent`);
  }

  async function skip(i: Item) {
    const err = await markDueSkipped(i.row, by);
    if (err) toast.error(err); else toast.success(`${i.contact.name}: skipped`);
  }

  async function sendAll() {
    if (!sendable.length) return;
    if (kind === 'cloud_api') {
      let ok = 0;
      for (const i of sendable) if (await send(i)) ok++;
      toast.success(`${ok} of ${sendable.length} reminders sent`);
      load();
      return;
    }
    setQueue(sendable);
    setStep(0);
  }
  const current = queue?.[step];
  function next() {
    if (!queue || step + 1 >= queue.length) { setQueue(null); load(); return; }
    setStep((s) => s + 1);
  }

  const open = (i: Item) => (i.contact.kind === 'monthly' ? openMonthlySponsorDrawer(i.contact.id) : openSponsorDrawer(i.contact.id));
  const who = (i: Item) => {
    const b = i.row.beneficiary_name?.trim();
    return b && b.toLowerCase() !== i.contact.name.trim().toLowerCase() ? ` — for ${b}${i.row.beneficiary_relation && i.row.beneficiary_relation !== 'Self' ? ` (${i.row.beneficiary_relation})` : ''}` : '';
  };

  const row = (i: Item) => {
    const t = reasonTitle(i.row);
    return (
      <div key={i.row.id} className="p-3 rounded-xl border border-border space-y-2">
        <div className="min-w-0">
          <div className="flex items-start gap-2 flex-wrap">
            <button type="button" className="font-medium hover:text-primary text-left break-words" onClick={() => open(i)}>{i.contact.name}{who(i)}</button>
            <Badge variant="secondary" className="font-normal text-xs whitespace-normal text-left">{t.icon} {t.en}{t.ta ? ` · ${t.ta}` : ''}</Badge>
          </div>
          <div className="text-xs text-muted-foreground mt-0.5 flex flex-wrap gap-x-2">
            <span className={cn(i.row.due_date < today ? 'text-destructive' : i.row.due_date === today ? 'text-warning' : '')}>{dueLabel(i.row.due_date, today)}{i.row.due_date !== today ? ` · ${shortDay(i.row.due_date)}` : ''}</span>
            <span>{i.phone ? displayPhone(i.phone) : 'No phone number'}</span>
            <span>{amountLabel(i.row.amount ?? i.contact.monthly_amount)}</span>
          </div>
        </div>
        {canSend && (
          <div className="flex items-center gap-2 flex-wrap">
            {i.validPhone ? (
              <Button size="sm" onClick={() => send(i)} disabled={busy === i.row.id}><MessageCircle className="h-4 w-4 mr-1.5" />{busy === i.row.id ? 'Sending…' : 'Send'}</Button>
            ) : (
              <Button size="sm" variant="outline" className="text-destructive" onClick={() => open(i)}><AlertTriangle className="h-4 w-4 mr-1.5" />Fix number</Button>
            )}
            <Button size="sm" variant="outline" onClick={() => setRecording(donationPresetFor(i.row, i.contact))}><IndianRupee className="h-4 w-4 mr-1" />Record donation</Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="h-9 w-9" aria-label="More actions"><MoreVertical className="h-4 w-4" /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => markSent(i)}><CheckCircle2 className="h-4 w-4 mr-2" />Mark sent (sent outside the app)</DropdownMenuItem>
                <DropdownMenuItem onClick={() => skip(i)}><SkipForward className="h-4 w-4 mr-2" />Skip this time</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>
    );
  };

  const section = (title: string, list: Item[], tone?: string) => list.length > 0 && (
    <div className="space-y-2">
      <h3 className={cn('text-xs font-semibold uppercase tracking-wide text-muted-foreground', tone)}>{title} ({list.length})</h3>
      {list.map(row)}
    </div>
  );

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0"><BellRing className="h-5 w-5" /></div>
          <div>
            <h2 className="font-semibold">{monthlyOnly ? 'Monthly dues' : 'Reminders Due'}</h2>
            <p className="text-sm text-muted-foreground">{monthlyOnly ? 'மாதாந்திர நிலுவைகள் — each monthly sponsor\'s dues: overdue, today and this week.' : 'நினைவூட்டல்கள் — monthly plans, special days and occasions, created automatically.'}</p>
          </div>
        </div>
        {canSend && sendable.length > 0 && (
          <Button onClick={sendAll} className="shrink-0 w-full sm:w-auto"><MessageCircle className="h-4 w-4 mr-2" />Send all due ({sendable.length})</Button>
        )}
      </div>

      {all.length === 0 ? (
        <div className="py-4 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-success" />{monthlyOnly ? 'No monthly dues this week.' : 'No reminders due this week.'}
        </div>
      ) : (
        <div className="space-y-4">
          {section('Overdue · நிலுவையில்', groups.overdue, 'text-destructive')}
          {section('Today · இன்று', groups.today)}
          {section('This week · இந்த வாரம்', groups.week)}
        </div>
      )}

      <div className="mt-4 pt-3 border-t border-border text-xs text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
        <span>{monthName(`${today.slice(0, 7)}-01`, 'en')}:</span>
        <span>Pending {data.month.pending}</span>
        <span className="text-primary">Sent {data.month.sent}</span>
        <span className="text-success">Received {data.month.donated}</span>
        <span>Skipped {data.month.skipped}</span>
      </div>

      <Dialog open={!!queue} onOpenChange={(o) => { if (!o) { setQueue(null); load(); } }}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Send all due · {queue ? `${step + 1} of ${queue.length}` : ''}</DialogTitle></DialogHeader>
          {current && ctx && (
            <div className="space-y-3">
              <div className="rounded-lg bg-muted p-3 text-sm">
                <div className="font-medium break-words">{current.contact.name}{who(current)}</div>
                <div className="text-muted-foreground">{displayPhone(current.phone)} · {reasonTitle(current.row).en} · {dueLabel(current.row.due_date, today)}</div>
              </div>
              <pre className="whitespace-pre-wrap text-sm rounded-lg border border-border p-3 max-h-60 overflow-y-auto font-sans">{reminderMessage(current.row, current.contact, ctx)}</pre>
              <div className="flex flex-wrap gap-2">
                <Button onClick={async () => { await send(current); next(); }} disabled={busy === current.row.id}><MessageCircle className="h-4 w-4 mr-2" />Open WhatsApp &amp; mark sent</Button>
                <Button variant="outline" onClick={next}><SkipForward className="h-4 w-4 mr-2" />Next</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {recording && (
        <RecordDonationDialog open={!!recording} onOpenChange={(o) => { if (!o) setRecording(null); }} preset={recording} onSaved={() => { setRecording(null); load(); }} />
      )}
    </Card>
  );
}

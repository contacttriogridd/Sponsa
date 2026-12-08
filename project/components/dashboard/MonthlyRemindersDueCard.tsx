'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BellRing, CheckCircle2, MessageCircle, SkipForward } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/lib/auth-context';
import { amountLabel } from '@/lib/amount';
import { displayPhone } from '@/lib/phone';
import { shortDay } from '@/lib/observances';
import { todayIst } from '@/lib/monthly-sponsors';
import { buildRequestMessage, monthName } from '@/lib/monthly-request';
import { loadRequestContext, type RequestContext } from '@/lib/monthly-requests-store';
import { RECURRENCE_OPTIONS, dueLabel, monthOf, reminderMonthCounts, remindersDue, type DueReminder } from '@/lib/monthly-reminders';
import { ensureMonthlyReminders, loadPanel, markReminderSent, type PanelData, type PanelSponsor } from '@/lib/monthly-reminders-store';
import { channelFor, sendReminder } from '@/lib/reminder-sender';
import { openMonthlySponsorDrawer, useDrawerDataChanged } from '@/lib/drawer-store';
import { cn } from '@/lib/utils';

type Due = DueReminder<PanelSponsor>;

function basisChip(d: Due): string {
  const o = RECURRENCE_OPTIONS.find((x) => x.value === d.row.basis)!;
  return d.row.basis === 'monthly' ? `${o.icon} Day ${Number(d.row.due_date.slice(8, 10))}` : `${o.icon} ${o.en} · ${o.ta}`;
}

/**
 * Dashboard: monthly sponsors whose reminder is due today or this week —
 * generated automatically every month (no duplicates), Amavasai / Pournami
 * sponsors from N days before (Settings). One-click Send, or Send all due.
 * Pending → Sent (date/time) → Donation Received; sent ones don't show again.
 */
export function MonthlyRemindersDueCard() {
  const { appUser } = useAuth();
  const by = { id: appUser?.id, name: appUser?.full_name || appUser?.email };
  const canSend = appUser?.role === 'admin' || appUser?.role === 'collector';
  const today = todayIst();
  const [data, setData] = useState<PanelData | null>(null);
  const [ctx, setCtx] = useState<RequestContext | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [queue, setQueue] = useState<Due[] | null>(null);
  const [step, setStep] = useState(0);

  const load = useCallback(async (force = false) => {
    await ensureMonthlyReminders(today, force).catch(() => false);
    const [panel, c] = await Promise.all([loadPanel(today), ctx ? Promise.resolve(ctx) : loadRequestContext()]);
    setData(panel);
    setCtx(c);
  }, [today, ctx]);
  // Load once per day; later refreshes come from data changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [today]);
  const refresh = useCallback(() => { load(); }, [load]);
  useDrawerDataChanged(refresh);

  const due = useMemo(() => (data?.ready ? remindersDue(data.rows, data.sponsors, today, data.lunarDays) : { today: [], week: [] }), [data, today]);
  const all = useMemo(() => [...due.today, ...due.week], [due]);
  const counts = useMemo(() => reminderMonthCounts(data?.monthRows || [], monthOf(today)), [data, today]);
  const kind = ctx ? channelFor(ctx.sendMode) : 'link';

  if (!data) return null;
  if (!data.ready) {
    return appUser?.role === 'admin'
      ? <Card className="p-4 text-sm text-muted-foreground">Monthly Reminders Due needs database migration 00034. Run it in the Supabase SQL Editor, then reload.</Card>
      : null;
  }

  const messageFor = (d: Due) => buildRequestMessage(ctx!.templates, d.sponsor, monthOf(d.row.due_date), ctx!.defaultLanguage, ctx!.org, ctx!.pay);

  /** One reminder: opens WhatsApp (or sends through the API) and marks it sent. */
  async function send(d: Due, forceLink = false): Promise<boolean> {
    if (!ctx || !d.phone || !d.validPhone) return false;
    const message = messageFor(d);
    const channel = forceLink ? 'link' : kind;
    setBusy(d.row.id);
    const r = await sendReminder(channel, d.phone, message);
    if (!r.ok) {
      setBusy(null);
      if (r.notConfigured) {
        toast.error('The WhatsApp API is not configured.', { action: { label: 'Open WhatsApp', onClick: () => { send(d, true); } } });
      } else toast.error(`${d.sponsor.name}: ${r.error}`);
      return false;
    }
    const err = await markReminderSent(d.row, d.sponsor, by, { channel: r.channel, language: ctx.defaultLanguage, message });
    setBusy(null);
    if (err) { toast.error(err); return false; }
    toast.success(`${d.sponsor.name}: reminder sent`);
    return true;
  }

  async function sendAll() {
    const list = all.filter((d) => d.validPhone);
    if (!list.length) return;
    if (kind === 'cloud_api') {
      let ok = 0;
      for (const d of list) if (await send(d)) ok++;
      toast.success(`${ok} of ${list.length} reminders sent`);
      load();
      return;
    }
    // Link mode: one tap per sponsor (browsers open WhatsApp only from a tap).
    setQueue(list);
    setStep(0);
  }

  const current = queue?.[step];
  async function stepSend() {
    if (!current) return;
    await send(current);
    next();
  }
  function next() {
    if (!queue || step + 1 >= queue.length) { setQueue(null); load(); return; }
    setStep((s) => s + 1);
  }

  const row = (d: Due) => (
    <div key={d.row.id} className="flex flex-col sm:flex-row sm:items-center gap-2 p-3 rounded-xl border border-border">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" className="font-medium hover:text-primary text-left" onClick={() => openMonthlySponsorDrawer(d.sponsor.id)}>{d.sponsor.name}</button>
          <Badge variant="secondary" className="font-normal text-xs">{basisChip(d)}</Badge>
          <span className={cn('text-xs', d.row.due_date < today ? 'text-destructive' : d.today ? 'text-warning' : 'text-muted-foreground')}>
            {dueLabel(d.row.due_date, today)}{d.row.due_date !== today && ` · ${shortDay(d.row.due_date)}`}
          </span>
        </div>
        <div className="text-xs text-muted-foreground mt-0.5">
          {d.phone ? displayPhone(d.phone) : 'No phone number'} · {amountLabel(d.sponsor.monthly_amount)}
        </div>
      </div>
      {d.validPhone ? (
        canSend && (
          <Button size="sm" onClick={() => send(d)} disabled={busy === d.row.id} className="shrink-0">
            <MessageCircle className="h-4 w-4 mr-1.5" />{busy === d.row.id ? 'Sending…' : 'Send'}
          </Button>
        )
      ) : (
        <Button size="sm" variant="outline" className="shrink-0 text-destructive" onClick={() => openMonthlySponsorDrawer(d.sponsor.id)}>
          <AlertTriangle className="h-4 w-4 mr-1.5" />Fix number
        </Button>
      )}
    </div>
  );

  return (
    <Card className="p-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0"><BellRing className="h-5 w-5" /></div>
          <div>
            <h2 className="font-semibold">Monthly Reminders Due</h2>
            <p className="text-sm text-muted-foreground">மாதாந்திர நினைவூட்டல் — created automatically every month.</p>
          </div>
        </div>
        {canSend && all.some((d) => d.validPhone) && (
          <Button onClick={sendAll} className="shrink-0">
            <MessageCircle className="h-4 w-4 mr-2" />Send all due ({all.filter((d) => d.validPhone).length})
          </Button>
        )}
      </div>

      {all.length === 0 ? (
        <div className="py-4 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-success" />No monthly reminders due this week.
        </div>
      ) : (
        <div className="space-y-4">
          {due.today.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Today · இன்று ({due.today.length})</h3>
              {due.today.map(row)}
            </div>
          )}
          {due.week.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">This week · இந்த வாரம் ({due.week.length})</h3>
              {due.week.map(row)}
            </div>
          )}
        </div>
      )}

      <div className="mt-4 pt-3 border-t border-border text-xs text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
        <span>{monthName(monthOf(today), 'en')}:</span>
        <span>Pending {counts.pending}</span>
        <span className="text-primary">Sent {counts.sent}</span>
        <span className="text-success">Donation Received {counts.donated}</span>
      </div>

      <Dialog open={!!queue} onOpenChange={(o) => { if (!o) { setQueue(null); load(); } }}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Send all due · {queue ? `${step + 1} of ${queue.length}` : ''}</DialogTitle></DialogHeader>
          {current && ctx && (
            <div className="space-y-3">
              <div className="rounded-lg bg-muted p-3 text-sm">
                <div className="font-medium">{current.sponsor.name}</div>
                <div className="text-muted-foreground">{displayPhone(current.phone)} · {basisChip(current)} · {dueLabel(current.row.due_date, today)}</div>
              </div>
              <pre className="whitespace-pre-wrap text-sm rounded-lg border border-border p-3 max-h-60 overflow-y-auto font-sans">{messageFor(current)}</pre>
              <div className="flex flex-wrap gap-2">
                <Button onClick={stepSend} disabled={busy === current.row.id}><MessageCircle className="h-4 w-4 mr-2" />Open WhatsApp &amp; mark sent</Button>
                <Button variant="outline" onClick={next}><SkipForward className="h-4 w-4 mr-2" />Skip</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

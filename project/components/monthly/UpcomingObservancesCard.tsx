'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/card';
import { ObservanceChip } from '@/components/monthly/ObservanceChip';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { todayIst, whenLabel } from '@/lib/monthly-sponsors';
import { addDays } from '@/lib/star-days';
import { OBSERVANCE_META, shortDay, type ObservanceView } from '@/lib/observances';
import { loadObservances } from '@/lib/observances-store';
import { DEFAULT_LUNAR_REMINDER_DAYS, lunarDaysWithSponsors } from '@/lib/monthly-reminders';
import { useDrawerDataChanged } from '@/lib/drawer-store';
import { dayStatus, sponsorsForDay, statusCounts } from '@/lib/day-sponsors';
import { endOfNextMonth } from '@/lib/reminders-due';
import { loadDayStatusData, type DayStatusData } from '@/lib/reminders-due-store';
import { DaySponsorNames, type DayName } from '@/components/shared/DaySponsorNames';
import type { MonthlySponsor } from '@/lib/types';
import type { OptInPlan } from '@/lib/opt-ins';
import { loadOptInPlans } from '@/lib/opt-ins-store';
import { OptInPicker } from '@/components/monthly/OptInPicker';
import { Button } from '@/components/ui/button';
import { UserPlus } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Dashboard: Amavasai and Pournami for this month and next (Star Calendar
 * dates, admin-editable, IST), the monthly sponsors who give on each — shown
 * by name with Pending / Sent / Received (every active monthly sponsor is on
 * every Amavasai and Pournami) — then the next other observances with their
 * sponsors. Tap a name: Send reminder, Record donation, Open sponsor.
 */
export function UpcomingObservancesCard() {
  const { appUser } = useAuth();
  const [items, setItems] = useState<ObservanceView[] | null>(null);
  const [sponsors, setSponsors] = useState<MonthlySponsor[]>([]);
  const [lunarDays, setLunarDays] = useState(DEFAULT_LUNAR_REMINDER_DAYS);
  const [statusData, setStatusData] = useState<DayStatusData>({ reminders: [], donations: [] });
  const [plans, setPlans] = useState<OptInPlan[]>([]);
  const [picking, setPicking] = useState<ObservanceView | null>(null);
  const today = todayIst();

  const load = useCallback(() => {
    const to = endOfNextMonth(today) > addDays(today, 60) ? endOfNextMonth(today) : addDays(today, 60);
    loadObservances(today, to).then(setItems);
    loadDayStatusData(today, to).then(setStatusData);
    supabase.from('monthly_sponsors').select('*').then(({ data }) => setSponsors((data || []) as MonthlySponsor[]));
    loadOptInPlans().then(setPlans);
    supabase.from('organization_settings').select('*').limit(1).maybeSingle().then(({ data }) => {
      const n = (data as { lunar_reminder_days?: number | null } | null)?.lunar_reminder_days;
      setLunarDays(n ?? DEFAULT_LUNAR_REMINDER_DAYS);
    });
  }, [today]);
  useEffect(() => { load(); }, [load]);
  useDrawerDataChanged(load);

  const lunar = useMemo(
    () => lunarDaysWithSponsors(sponsors, (items || []).filter((e) => e.on <= endOfNextMonth(today)), today, lunarDays, plans),
    [sponsors, items, today, lunarDays, plans],
  );
  const others = useMemo(() => (items || []).filter((e) => e.event_key !== 'amavasai' && e.event_key !== 'pournami').slice(0, 3), [items]);
  // 20 Dec 2026 (C16): only the sponsors opted in for that day; the count and the names come from this one list.
  const namesFor = useCallback((event: ObservanceView): DayName[] => sponsorsForDay(event, sponsors, plans).map((s) => ({
    id: s.id, kind: 'monthly', name: s.name, amount: s.monthly_amount,
    status: dayStatus(s.id, event.on, event.event_key, statusData.reminders, statusData.donations),
  })), [sponsors, statusData, plans]);
  const isAdmin = appUser?.role === 'admin';
  const canEdit = isAdmin || appUser?.role === 'collector';
  const dayCard = (event: ObservanceView, daysUntil: number, highlight: boolean) => {
    const names = namesFor(event);
    const c = statusCounts(names.map((n) => n.status));
    return (
      <div key={event.id} className={cn('p-3 rounded-xl', highlight ? 'border-2 border-primary/30 bg-primary/5' : 'border border-border')}>
        <div className="flex flex-wrap items-center gap-2">
          <ObservanceChip item={event} isAdmin={isAdmin} onChanged={load} variant="row" />
          <span className="text-sm font-medium">{shortDay(event.on)}</span>
          <span className="text-xs text-muted-foreground ml-auto">{whenLabel(daysUntil)}</span>
          {canEdit && (
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setPicking(event)}>
              <UserPlus className="h-3.5 w-3.5 mr-1" />Edit sponsors · மாற்று
            </Button>
          )}
        </div>
        {names.length > 0 && (
          <div className="mt-1 text-xs text-muted-foreground">
            {c.total} sponsor{c.total === 1 ? '' : 's'} · {c.pending} pending · {c.sent} sent · {c.received} received
          </div>
        )}
        <DaySponsorNames names={names} date={event.on} reasonKey={event.event_key} reasonLabel={`${OBSERVANCE_META[event.event_key].short} · ${OBSERVANCE_META[event.event_key].ta}`}
          observanceId={event.id} onChanged={load} empty="No monthly sponsors for this day." showAll />
      </div>
    );
  };

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="font-semibold">Amavasai &amp; Pournami</h2>
          <p className="text-sm text-muted-foreground mt-1 break-words">அமாவாசை · பௌர்ணமி — monthly sponsors who opted in; highlighted {lunarDays} day{lunarDays === 1 ? '' : 's'} before.</p>
        </div>
        <Link href="/monthly-sponsors/star-calendar" className="text-sm text-primary hover:underline">Calendar</Link>
      </div>

      {!items && <div className="py-6 text-center text-muted-foreground">Loading…</div>}

      {items && lunar.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-3" aria-label="Upcoming Amavasai and Pournami dates">
          {lunar.map(({ event }) => (
            <span key={event.id} className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs', event.event_key === 'amavasai' ? 'border-slate-400/40 bg-slate-500/10' : 'border-amber-400/40 bg-amber-500/10')}>
              {OBSERVANCE_META[event.event_key].icon} {OBSERVANCE_META[event.event_key].ta} · {shortDay(event.on)} · <strong>{namesFor(event).length}</strong>
            </span>
          ))}
        </div>
      )}

      {items && (
        <div className="space-y-2">
          {lunar.slice(0, 4).map((d) => dayCard(d.event, d.daysUntil, d.inWindow))}

          {others.length > 0 && <h3 className="pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Other observances · விரத நாட்கள்</h3>}
          {others.map((e) => dayCard(e, Math.round((Date.parse(`${e.on}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000), false))}

          {items.length === 0 && (
            <div className="py-6 text-center text-sm text-muted-foreground">
              No observance dates loaded. An admin can import them in <Link href="/settings/calendar" className="text-primary hover:underline">Settings → Calendar</Link>.
            </div>
          )}
        </div>
      )}
      {picking && (
        <OptInPicker open={!!picking} onOpenChange={(o) => { if (!o) setPicking(null); }}
          title={`${OBSERVANCE_META[picking.event_key].short} · ${OBSERVANCE_META[picking.event_key].ta} — ${shortDay(picking.on)}`}
          optKey={picking.event_key} date={picking.on} sponsors={sponsors} plans={plans}
          onChanged={() => loadOptInPlans().then(setPlans)} />
      )}
    </Card>
  );
}

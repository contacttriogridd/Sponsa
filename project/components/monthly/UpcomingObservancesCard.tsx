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
import { amountLabel } from '@/lib/amount';
import { openMonthlySponsorDrawer, useDrawerDataChanged } from '@/lib/drawer-store';
import type { MonthlySponsor } from '@/lib/types';
import { cn } from '@/lib/utils';

/** Last day of the month after `today`'s month. */
function endOfNextMonth(today: string): string {
  const [y, m] = today.split('-').map(Number);
  const d = new Date(Date.UTC(y, m + 1, 0));
  return d.toISOString().slice(0, 10);
}

/**
 * Dashboard: Amavasai and Pournami for this month and next (Star Calendar
 * dates, admin-editable, IST), the monthly sponsors who give on each — shown
 * from N days before (Settings) — then the next other observances.
 */
export function UpcomingObservancesCard() {
  const { appUser } = useAuth();
  const [items, setItems] = useState<ObservanceView[] | null>(null);
  const [sponsors, setSponsors] = useState<MonthlySponsor[]>([]);
  const [lunarDays, setLunarDays] = useState(DEFAULT_LUNAR_REMINDER_DAYS);
  const today = todayIst();

  const load = useCallback(() => {
    loadObservances(today, endOfNextMonth(today) > addDays(today, 60) ? endOfNextMonth(today) : addDays(today, 60)).then(setItems);
    supabase.from('monthly_sponsors').select('*').then(({ data }) => setSponsors((data || []) as MonthlySponsor[]));
    supabase.from('organization_settings').select('*').limit(1).maybeSingle().then(({ data }) => {
      const n = (data as { lunar_reminder_days?: number | null } | null)?.lunar_reminder_days;
      setLunarDays(n ?? DEFAULT_LUNAR_REMINDER_DAYS);
    });
  }, [today]);
  useEffect(() => { load(); }, [load]);
  useDrawerDataChanged(load);

  const lunar = useMemo(
    () => lunarDaysWithSponsors(sponsors, (items || []).filter((e) => e.on <= endOfNextMonth(today)), today, lunarDays),
    [sponsors, items, today, lunarDays],
  );
  const others = useMemo(() => (items || []).filter((e) => e.event_key !== 'amavasai' && e.event_key !== 'pournami').slice(0, 3), [items]);

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="font-semibold">Amavasai &amp; Pournami</h2>
          <p className="text-sm text-muted-foreground mt-1">அமாவாசை · பௌர்ணமி — monthly sponsors shown {lunarDays} day{lunarDays === 1 ? '' : 's'} before.</p>
        </div>
        <Link href="/monthly-sponsors/star-calendar" className="text-sm text-primary hover:underline">Calendar</Link>
      </div>

      {!items && <div className="py-6 text-center text-muted-foreground">Loading…</div>}

      {items && lunar.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-3" aria-label="Upcoming Amavasai and Pournami dates">
          {lunar.map(({ event }) => (
            <span key={event.id} className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs', event.event_key === 'amavasai' ? 'border-slate-400/40 bg-slate-500/10' : 'border-amber-400/40 bg-amber-500/10')}>
              {OBSERVANCE_META[event.event_key].icon} {OBSERVANCE_META[event.event_key].ta} · {shortDay(event.on)}
            </span>
          ))}
        </div>
      )}

      {items && (
        <div className="space-y-2">
          {lunar.filter((d) => d.inWindow).map((d) => (
            <div key={d.event.id} className="p-3 rounded-xl border-2 border-primary/30 bg-primary/5">
              <div className="flex flex-wrap items-center gap-2">
                <ObservanceChip item={d.event} isAdmin={appUser?.role === 'admin'} onChanged={load} variant="row" />
                <span className="text-sm font-medium">{shortDay(d.event.on)}</span>
                <span className="text-xs text-muted-foreground ml-auto">{whenLabel(d.daysUntil)}</span>
              </div>
              {d.sponsors.length ? (
                <ul className="mt-2 space-y-1">
                  {d.sponsors.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-2 text-sm">
                      <button type="button" className="hover:text-primary text-left font-medium" onClick={() => openMonthlySponsorDrawer(s.id)}>{s.name}</button>
                      <span className="text-xs text-muted-foreground">{amountLabel(s.monthly_amount)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">No monthly sponsors for this day.</p>
              )}
            </div>
          ))}
          {lunar.filter((d) => !d.inWindow).slice(0, 2).map((d) => (
            <div key={d.event.id} className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl border border-border">
              <span className="text-sm font-medium w-24 shrink-0">{shortDay(d.event.on)}</span>
              <ObservanceChip item={d.event} isAdmin={appUser?.role === 'admin'} onChanged={load} variant="row" />
              <span className="text-xs text-muted-foreground">{d.sponsors.length ? `${d.sponsors.length} sponsor${d.sponsors.length === 1 ? '' : 's'}` : ''}</span>
              <span className="text-xs text-muted-foreground ml-auto">{whenLabel(d.daysUntil)}</span>
            </div>
          ))}

          {others.length > 0 && <h3 className="pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Other observances · விரத நாட்கள்</h3>}
          {others.map((e) => (
            <div key={e.id} className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl border border-border">
              <span className="text-sm font-medium w-24 shrink-0">{shortDay(e.on)}</span>
              <ObservanceChip item={e} isAdmin={appUser?.role === 'admin'} onChanged={load} variant="row" />
              <span className="text-xs text-muted-foreground ml-auto">{whenLabel(Math.round((Date.parse(`${e.on}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000))}</span>
            </div>
          ))}

          {items.length === 0 && (
            <div className="py-6 text-center text-sm text-muted-foreground">
              No observance dates loaded. An admin can import them in <Link href="/settings/calendar" className="text-primary hover:underline">Settings → Calendar</Link>.
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { UserPlus } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SendWishButton } from '@/components/monthly/SendWishButton';
import { OptInPicker } from '@/components/monthly/OptInPicker';
import { supabase } from '@/lib/supabase/client';
import { useAuth } from '@/lib/auth-context';
import { STARS } from '@/lib/natchathiram';
import { daysBetween, familyStarSubjects, formatStarDate, parentIdOf, subjectLabel, todayIst, upcomingStarDays, whenLabel, type UpcomingStarDay } from '@/lib/monthly-sponsors';
import { addDays } from '@/lib/star-days';
import { loadStarCalendar } from '@/lib/star-calendar-store';
import { monthName } from '@/lib/monthly-request';
import { STAR_DAY_KEY, monthBounds, optedIn, type OptInPlan } from '@/lib/opt-ins';
import { loadOptInPlans } from '@/lib/opt-ins-store';
import { openMonthlySponsorDrawer, useDrawerDataChanged } from '@/lib/drawer-store';
import type { MonthlyFamilyMember, MonthlySponsor } from '@/lib/types';
import { cn } from '@/lib/utils';

/**
 * Dashboard card (20 Dec 2026, C15): every monthly sponsor who opted in to
 * give on their star day this month, with each star day in the month — this
 * week first. "Choose sponsors" opts sponsors in or out for the month.
 */
export function StarDaysThisWeekCard() {
  const { appUser } = useAuth();
  const canEdit = appUser?.role === 'admin' || appUser?.role === 'collector';
  const today = todayIst();
  const { start, end } = monthBounds(today);
  const [base, setBase] = useState<MonthlySponsor[]>([]);
  const [members, setMembers] = useState<MonthlyFamilyMember[]>([]);
  const [plans, setPlans] = useState<OptInPlan[]>([]);
  const [rows, setRows] = useState<Awaited<ReturnType<typeof loadStarCalendar>> | null>(null);
  const [picking, setPicking] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('monthly_sponsors').select('*').eq('status', 'active');
    if (error) { setRows([]); return; } // migration 00011 not applied yet
    const { data: fam } = await supabase.from('monthly_family_members').select('*');
    setBase(((data || []) as MonthlySponsor[]).filter((s) => !s.deleted_at));
    setMembers((fam || []) as MonthlyFamilyMember[]);
    setPlans(await loadOptInPlans());
    setRows(await loadStarCalendar(addDays(start, -1), end));
  }, [start, end]);
  useEffect(() => { load(); }, [load]);
  useDrawerDataChanged(load);

  const items: UpcomingStarDay[] | null = useMemo(() => {
    if (!rows) return null;
    const opted = optedIn(base, STAR_DAY_KEY, today, plans);
    const subjects = [...opted, ...familyStarSubjects(opted, members)];
    return upcomingStarDays(subjects, rows, start, daysBetween(start, end) + 1);
  }, [rows, base, members, plans, today, start, end]);
  const week = (items || []).filter((u) => u.occurrence.date >= today && u.occurrence.date <= addDays(today, 6));
  const later = (items || []).filter((u) => !week.includes(u));
  const optedCount = useMemo(() => optedIn(base, STAR_DAY_KEY, today, plans).length, [base, today, plans]);

  const row = (u: UpcomingStarDay) => {
    const days = daysBetween(today, u.occurrence.date);
    return (
      <div key={`${u.sponsor.id}-${u.occurrence.date}`} className={cn('flex items-center gap-3 p-3 rounded-xl border border-border hover:bg-muted/50 transition-colors', days < 0 && 'opacity-60')}>
        <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center text-lg shrink-0">⭐</div>
        <div className="flex-1 min-w-0">
          <button type="button" onClick={() => openMonthlySponsorDrawer(parentIdOf(u.sponsor))} className="font-medium break-words hover:text-primary text-left block max-w-full">{subjectLabel(u.sponsor)}</button>
          <div className="text-sm text-muted-foreground break-words">
            {STARS[u.sponsor.star!].ta} ({STARS[u.sponsor.star!].en}) · {formatStarDate(u.occurrence.date)} · {days < 0 ? 'Passed · முடிந்தது' : whenLabel(days)}
          </div>
        </div>
        {days >= 0 && <div className="hidden sm:block"><SendWishButton sponsor={u.sponsor} starDate={u.occurrence.date} /></div>}
      </div>
    );
  };

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-5">
        <div className="min-w-0">
          <h2 className="font-semibold">Star days this week</h2>
          <p className="text-sm text-muted-foreground mt-1 break-words">நட்சத்திர நாட்கள் — {optedCount} monthly sponsor{optedCount === 1 ? '' : 's'} opted in for {monthName(start, 'en')} · {monthName(start, 'ta')}.</p>
        </div>
        <div className="flex items-center gap-2">
          {canEdit && <Button type="button" size="sm" variant="outline" onClick={() => setPicking(true)}><UserPlus className="h-4 w-4 mr-1.5" />Choose sponsors · தேர்வு</Button>}
          <Link href="/monthly-sponsors/star-calendar" className="text-sm text-primary hover:underline">View all</Link>
        </div>
      </div>
      <div className="space-y-3">
        {week.map(row)}
        {items && week.length === 0 && <div className="py-3 text-center text-sm text-muted-foreground">No star days this week.</div>}
        {later.length > 0 && <h3 className="pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Rest of {monthName(start, 'en')} · இந்த மாதம்</h3>}
        {later.map(row)}
        {!items && <div className="py-6 text-center text-muted-foreground">Loading…</div>}
      </div>
      {picking && (
        <OptInPicker open={picking} onOpenChange={setPicking} title="Star day · நட்சத்திர நாள்" optKey={STAR_DAY_KEY} date={today}
          sponsors={base.filter((s) => s.star != null)} plans={plans} onChanged={() => loadOptInPlans().then(setPlans)} />
      )}
    </Card>
  );
}

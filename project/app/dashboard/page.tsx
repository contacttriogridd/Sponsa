'use client';

import { purposeSuffix } from '@/lib/donation-purpose';
import { sponsorTotal, type CountMonthly } from '@/lib/sponsor-totals';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, Gift, HandHeart, Users, CalendarDays, ArrowRight, Phone, MessageCircle, CheckCircle2, TrendingUp } from 'lucide-react';
import { AppLayout } from '@/components/layout/AppLayout';
import { StatCard } from '@/components/shared/StatCard';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase/client';
import type { Donation, Sponsor, SpecialOccasion, SponsorshipRequest, Task } from '@/lib/types';
import { formatCurrency, formatDateShort, OCCASION_ICONS, normalizeDonationType } from '@/lib/constants';
import { occasionHeadline, occasionRelation } from '@/lib/occasion-text';
import { StarDaysThisWeekCard } from '@/components/monthly/StarDaysThisWeekCard';
import { DatesBoard } from '@/components/dashboard/DatesBoard';
import { RemindersDueCard } from '@/components/dashboard/RemindersDueCard';
import { RecordDonationButton } from '@/components/shared/RecordDonationDialog';
import { receivedInMonth, sumDonations } from '@/lib/donations';
import { todayIst } from '@/lib/monthly-sponsors';
import { UpcomingObservancesCard } from '@/components/monthly/UpcomingObservancesCard';
import { openSponsorDrawer, useDrawerDataChanged } from '@/lib/drawer-store';
import { TodayReminders } from '@/components/dashboard/TodayReminders';
import { UpcomingPastCards } from '@/components/dashboard/UpcomingPastCards';
import { loadReminderData, useLiveRefresh, type ReminderData } from '@/lib/today-reminders-store';
import { MonthlyRequestsCard } from '@/components/dashboard/MonthlyRequestsCard';
import { FestivalDueCard } from '@/components/dashboard/FestivalDueCard';
import { CalendarCoverageWarning } from '@/components/settings/CalendarCoverageWarning';
import { dashboardRows, type DashboardSectionId } from '@/lib/dashboard-sections';
import { peopleByCategory } from '@/lib/sponsor-categories';
import { SponsorCategoryBreakdown } from '@/components/shared/SponsorCategoryBreakdown';
import { Fragment, type ReactNode } from 'react';

const todayLabel = () => new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });

export default function DashboardPage() {
  const [sponsors, setSponsors] = useState<Sponsor[]>([]); const [occasions, setOccasions] = useState<SpecialOccasion[]>([]); const [donations, setDonations] = useState<Donation[]>([]); const [requests, setRequests] = useState<SponsorshipRequest[]>([]); const [tasks, setTasks] = useState<Task[]>([]); const [loading, setLoading] = useState(true); const [monthlySponsors, setMonthlySponsors] = useState<CountMonthly[]>([]);
  const [reminders, setReminders] = useState<ReminderData | null>(null);
  const [listed, setListed] = useState<Set<string> | undefined>(undefined);
  const load = useCallback(async()=>{ const [s,o,d,r,t]=await Promise.all([supabase.from('sponsors').select('*').eq('status','active').is('deleted_at',null),supabase.from('special_occasions').select('*').eq('active',true),supabase.from('donations').select('*').order('donation_date',{ascending:false}).order('created_at',{ascending:false}),supabase.from('sponsorship_requests').select('*').in('status',['pending','contacted','interested']),supabase.from('tasks').select('*').neq('status','Completed').order('due_date')]);
    // Total Sponsors also counts monthly sponsors with no regular sponsor record (a linked one is the same person).
    // A link to a sponsor no longer in the Sponsors list (deleted, or moved to Monthly) does not count, so the person is counted once.
    Promise.all([supabase.from('monthly_sponsors').select('id, status, sponsor_id, deleted_at'), supabase.from('sponsors').select('id').is('deleted_at', null)])
      .then(([{ data, error }, ids]) => { if (!error) setMonthlySponsors((data || []) as CountMonthly[]); if (!ids.error) setListed(new Set((ids.data || []).map((x) => x.id as string))); }); setSponsors((s.data||[]) as Sponsor[]);setOccasions((o.data||[]) as SpecialOccasion[]);setDonations((d.data||[]) as Donation[]);setRequests((r.data||[]) as SponsorshipRequest[]);setTasks((t.data||[]) as Task[]);setLoading(false); setReminders(await loadReminderData(true)); },[]);
  useEffect(() => { load(); }, [load]);
  useLiveRefresh(load);
  useDrawerDataChanged(load);
  const sponsorById = useMemo(()=>new Map(sponsors.map(x=>[x.id,x])),[sponsors]);
  const thisWeekCount = useMemo(()=>new Set((reminders?.items||[]).filter(i=>i.group==='today'||(i.group==='upcoming'&&i.days<=7)).map(i=>i.key.replace('#next',''))).size,[reminders]); // Totals from every donation row (this used to add up only the 5 latest donations).
  const groups = useMemo(()=>peopleByCategory(sponsors, occasions),[sponsors, occasions]);
  const totalDonations=sumDonations(donations); const monthTotal=sumDonations(receivedInMonth(donations,`${todayIst().slice(0,7)}-01`)); const people=donations.reduce((a,d)=>a+Number(d.people_helped||0),0); const recent=donations.slice(0,5);
  // Every block comes from lib/dashboard-sections (shown in that order; hidden ones are not rendered, their data stays).
  const SECTIONS: Record<DashboardSectionId, () => ReactNode> = {
    'calendar-warning': () => <CalendarCoverageWarning />,
    'today-reminders': () => <TodayReminders data={reminders} onChanged={load} />,
    'monthly-requests': () => <MonthlyRequestsCard />,
    'festival-due': () => <FestivalDueCard />,
    'reminders-due-card': () => <RemindersDueCard />,
    'dates-board': () => <DatesBoard items={reminders?.items||[]} />,
    'stats': () => <div className="grid grid-cols-2 xl:grid-cols-5 gap-3 lg:gap-4"><StatCard label="Total Sponsors" value={sponsorTotal(sponsors, monthlySponsors, 'active', listed)} icon={Users} iconColor="text-primary" /><StatCard label="Special Days This Week" value={thisWeekCount} icon={CalendarDays} iconColor="text-warning" /><StatCard label="Pending Follow-ups" value={tasks.length} icon={Bell} iconColor="text-destructive" /><StatCard label="Total Donations" value={formatCurrency(totalDonations)} icon={Gift} iconColor="text-success" trend={`This month ${formatCurrency(monthTotal)}`} /><StatCard label="People Helped" value={people} icon={HandHeart} iconColor="text-primary" /></div>,
    'sponsor-breakdown': () => <SponsorCategoryBreakdown groups={groups} total={sponsorTotal(sponsors, monthlySponsors, 'active', listed)} note="Total Sponsors counts each sponsor once; a person is listed under every category they have." />,
    'upcoming-past': () => <UpcomingPastCards items={reminders?.items||[]} />,
    'follow-ups': () => <Card className="p-5"><div className="flex items-center justify-between mb-4"><h2 className="font-semibold">Follow-ups</h2><Link href="/sponsorships" className="text-sm text-primary">View all</Link></div><div className="space-y-3">{tasks.slice(0,3).map(task=><div key={task.id} className="flex items-start gap-3"><div className="mt-1 h-2 w-2 rounded-full bg-warning" /><div className="flex-1"><div className="text-sm font-medium">{task.title}</div><div className="text-xs text-muted-foreground">Due {task.due_date?formatDateShort(task.due_date):'soon'}{sponsorById.get(task.sponsor_id)&&<> · <button type="button" className="text-primary hover:underline" onClick={()=>openSponsorDrawer(task.sponsor_id)}>{sponsorById.get(task.sponsor_id)!.full_name}</button></>}</div></div><Badge variant="outline" className="text-xs">{task.status}</Badge></div>)}{tasks.length===0&&<p className="text-sm text-muted-foreground">No pending follow-ups.</p>}</div></Card>,
    'recent-donations': () => <Card className="p-5"><div className="flex items-center justify-between mb-4"><h2 className="font-semibold">Recent donations</h2><Link href="/donations" className="text-sm text-primary">View all</Link></div><div className="space-y-3">{recent.slice(0,3).map(d=><div key={d.id} className="flex items-center gap-3"><div className="h-8 w-8 rounded-lg bg-success/10 flex items-center justify-center"><TrendingUp className="h-4 w-4 text-success" /></div><div className="flex-1"><div className="text-sm font-medium break-words">{d.occasion_name||`${normalizeDonationType(d.type)} donation`}{purposeSuffix(d)&&<span className="font-normal text-muted-foreground">{purposeSuffix(d)}</span>}</div><div className="text-xs text-muted-foreground">{formatDateShort(d.donation_date)}{sponsorById.get(d.sponsor_id)&&<> · <button type="button" className="text-primary hover:underline" onClick={()=>openSponsorDrawer(d.sponsor_id)}>{sponsorById.get(d.sponsor_id)!.full_name}</button></>}</div></div><div className="font-semibold text-sm">{formatCurrency(Number(d.amount))}</div></div>)}</div></Card>,
    'star-days': () => <StarDaysThisWeekCard />,
    'observances': () => <UpcomingObservancesCard />,
  };
  const section = (id: DashboardSectionId) => SECTIONS[id]();
  if (loading) return <AppLayout><LoadingSkeleton variant="grid" className="mb-6" /><LoadingSkeleton /></AppLayout>;
  return <AppLayout><div className="space-y-6"><div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3"><div><p className="text-sm text-muted-foreground">{todayLabel()}</p><h1 className="text-2xl lg:text-3xl font-semibold mt-1">Good morning<span className="text-primary">.</span></h1><p className="text-muted-foreground mt-1">Here is what needs your attention today.</p></div><div className="flex gap-2"><RecordDonationButton variant="outline" onSaved={()=>load()} /><Link href="/sponsors/new"><Button><Users className="h-4 w-4 mr-2" />Add Sponsor</Button></Link></div></div>
  {dashboardRows().map((ids)=>ids.length>1
    ? <div key={ids.join('+')} className="grid xl:grid-cols-2 gap-6 items-start">{ids.map((id)=><div key={id} className="min-w-0 space-y-6">{section(id)}</div>)}</div>
    : <Fragment key={ids[0]}>{section(ids[0])}</Fragment>)}
  </div></AppLayout>;
}

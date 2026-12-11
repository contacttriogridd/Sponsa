'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { nextYearMissing } from '@/lib/observances';
import { observancesLastDate } from '@/lib/observances-store';
import { todayIst } from '@/lib/monthly-sponsors';

/** Admin, from 1 November: next year's Amavasai / Pournami / special-day dates are not loaded yet. */
export function CalendarCoverageWarning() {
  const { appUser } = useAuth();
  const [year, setYear] = useState<number | null>(null);
  useEffect(() => {
    if (appUser?.role !== 'admin') return;
    observancesLastDate().then((last) => setYear(nextYearMissing(todayIst(), last))).catch(() => null);
  }, [appUser?.role]);
  if (!year) return null;
  return (
    <div className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm" role="alert">
      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-warning" />
      <span className="break-words">
        Special day dates for {year} are not loaded. Import them in <Link href="/settings/calendar" className="text-primary underline">Settings → Calendar</Link> so {year}&apos;s Amavasai, Pournami and other reminders are made.
      </span>
    </div>
  );
}

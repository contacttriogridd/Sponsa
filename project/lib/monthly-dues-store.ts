import { supabase } from '@/lib/supabase/client';
import { loadObservances } from '@/lib/observances-store';
import { monthEndOf, type DueDonation, type DuePayment, type DueEvent } from '@/lib/monthly-dues';
import type { MonthlySponsor } from '@/lib/types';

export interface MonthlyDuesData {
  sponsors: MonthlySponsor[];
  payments: DuePayment[];
  /** Monthly sponsors' donations for the whole year of the month (and a little either side, for "for month" dates). */
  donations: DueDonation[];
  /** Calendar events in the month (for event-plan amounts and due dates). */
  events: DueEvent[];
}

/** Everything lib/monthly-dues needs for one month (YYYY-MM-01). */
export async function loadMonthlyDues(month: string): Promise<MonthlyDuesData> {
  const year = month.slice(0, 4);
  const [s, p, d, events] = await Promise.all([
    supabase.from('monthly_sponsors').select('*'),
    supabase.from('monthly_payments').select('monthly_sponsor_id, month, status, amount').eq('month', month),
    supabase.from('donations').select('*')
      .not('monthly_sponsor_id', 'is', null)
      .gte('donation_date', `${Number(year) - 1}-11-01`).lte('donation_date', `${Number(year) + 1}-02-28`),
    loadObservances(month, monthEndOf(month)).catch(() => []),
  ]);
  return {
    sponsors: ((s.data || []) as MonthlySponsor[]).filter((x) => !x.deleted_at),
    payments: (p.data || []) as DuePayment[],
    donations: (d.data || []) as DueDonation[],
    events,
  };
}

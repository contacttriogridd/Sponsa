import { supabase } from '@/lib/supabase/client';
import { monthBounds, monthOverride, standingStarRow, STAR_DAY_KEY, type OptInPlan } from '@/lib/opt-ins';

const COLS = 'id, monthly_sponsor_id, plan_type, start_date, end_date, active, source';

/** Opt-in rows written from the app (star days and one-month changes). Empty before migration 00036. */
export async function loadOptInPlans(): Promise<OptInPlan[]> {
  const { data, error } = await supabase.from('sponsorship_plans').select(COLS).eq('source', 'app').not('monthly_sponsor_id', 'is', null);
  return error ? [] : ((data || []) as OptInPlan[]);
}

/** Opt a sponsor in or out of `key` for the month of `date` only (one row per sponsor, key and month). */
export async function setMonthOptIn(sponsorId: string, key: string, date: string, on: boolean, plans: OptInPlan[], amount: number | null = null): Promise<string | null> {
  const row = monthOverride(sponsorId, key, date, plans);
  const { start, end } = monthBounds(date);
  const res = row?.id
    ? await supabase.from('sponsorship_plans').update({ active: on, updated_at: new Date().toISOString() }).eq('id', row.id)
    : await supabase.from('sponsorship_plans').insert({ monthly_sponsor_id: sponsorId, plan_type: key, start_date: start, end_date: end, active: on, source: 'app', expected_amount: amount });
  return res.error ? 'Could not save the change. Only an admin or collector can change opt-ins.' : null;
}

/** "Give on star day" every month (from the form or the card). */
export async function setStandingStarDay(sponsorId: string, on: boolean, plans: OptInPlan[], from: string): Promise<string | null> {
  const row = standingStarRow(sponsorId, plans);
  if (!row && !on) return null;
  const res = row?.id
    ? await supabase.from('sponsorship_plans').update({ active: on, updated_at: new Date().toISOString() }).eq('id', row.id)
    : await supabase.from('sponsorship_plans').insert({ monthly_sponsor_id: sponsorId, plan_type: STAR_DAY_KEY, start_date: monthBounds(from).start, end_date: null, active: true, source: 'app' });
  return res.error ? 'Could not save "Give on star day".' : null;
}

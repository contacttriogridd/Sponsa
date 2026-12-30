/**
 * Festival Wishes data (Supabase): festivals, their dates per year (migration 00042),
 * and each festival's next occurrence. The rules are in lib/festival.ts.
 */

import { supabase } from '@/lib/supabase/client';
import { todayIst } from '@/lib/monthly-sponsors';
import { nextOccurrence, sortOccurrences, type Festival, type FestivalDate, type FestivalOccurrence } from '@/lib/festival';

export interface FestivalData {
  festivals: Festival[];
  dates: FestivalDate[];
  occurrences: FestivalOccurrence[];
  today: string;
  /** False until migration 00042 has been run (no festival_dates table). */
  datesReady: boolean;
}

export async function loadFestivalData(opts: { activeOnly?: boolean } = {}): Promise<FestivalData> {
  const today = todayIst();
  const ty = Number(today.slice(0, 4));
  let fq = supabase.from('festivals').select('*').order('sort_order').order('name_en');
  if (opts.activeOnly) fq = fq.eq('is_active', true);
  const [f, d] = await Promise.all([
    fq,
    supabase.from('festival_dates').select('id, festival_id, year, date, confirmed').gte('year', ty - 1).lte('year', ty + 2),
  ]);
  if (f.error) throw new Error(f.error.message);
  const festivals = (f.data || []) as Festival[];
  const dates = (d.error ? [] : d.data || []) as FestivalDate[];
  return {
    festivals, dates, today, datesReady: !d.error,
    occurrences: sortOccurrences(festivals.map((x) => nextOccurrence(x, dates, today))),
  };
}

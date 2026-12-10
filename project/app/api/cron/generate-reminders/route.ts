import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { generateWindow, istToday } from '@/lib/reminders-due';

export const dynamic = 'force-dynamic';

/**
 * Reminders Due generator, triggered by Vercel Cron daily at 00:30 UTC =
 * 6:00 AM IST (see vercel.json). Vercel sends `Authorization: Bearer $CRON_SECRET`.
 *
 * Calls generate_due_reminders() (migration 00036) for two weeks back to the
 * end of next month. The database never makes duplicates (one reminder per
 * sponsor + reason + beneficiary + date), so running it again — or the
 * dashboard running it on load — is harmless.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    return NextResponse.json({ error: 'Supabase is not configured on the server.' }, { status: 500 });
  }
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const window = generateWindow(istToday());
  const { data, error } = await supabase.rpc('generate_due_reminders', window);
  if (error) return NextResponse.json({ error: error.message, ...window }, { status: 500 });
  return NextResponse.json({ created: Number(data) || 0, ...window });
}

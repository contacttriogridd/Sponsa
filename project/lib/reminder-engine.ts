import { supabase } from '@/lib/supabase/client';
import type { MessageTemplate, Sponsor, SpecialOccasion } from '@/lib/types';
import { DEFAULT_INTERVALS, getDueReminders, toDateKey } from '@/lib/due-reminders';
import { sendWhatsAppMessage } from '@/lib/whatsapp';
import { organizationNamesFrom } from '@/lib/organization';
import { renderTemplate } from '@/lib/templates';
import { runMonthlySponsorReminders } from '@/lib/monthly-reminder-engine';

/** Maps an occasion to the approved template type used to wish the sponsor. */
function templateTypeFor(occasion: SpecialOccasion): string | null {
  if (occasion.occasion_type === 'Birthday') {
    return occasion.family_member_id || occasion.occasion_type_key === 'family_birthday' ? 'Child Birthday' : 'Birthday Wish';
  }
  if (occasion.occasion_type === 'Wedding Anniversary' || occasion.occasion_type === 'Business Anniversary') {
    return 'Anniversary Wish';
  }
  return null;
}

/**
 * Scans active special occasions, and for any whose next occurrence lands on
 * one of the organization's configured reminder intervals (7/3/1/0 days by
 * default) as of today, creates a `reminders` row (deduplicated in the DB by
 * occasion + occurrence year + interval) and, only for newly-created
 * reminders, a matching `notifications` row so the collector sees it once.
 */
export async function runReminderEngine(currentUserId: string): Promise<{ created: number }> {
  const [{ data: org }, { data: occasions }, { data: sponsors }, { data: templates }] = await Promise.all([
    supabase.from('organization_settings').select('*').limit(1).maybeSingle(),
    supabase.from('special_occasions').select('*').eq('active', true),
    supabase.from('sponsors').select('*').eq('status', 'active').is('deleted_at', null),
    supabase.from('message_templates').select('*').eq('is_approved', true),
  ]);

  const intervals: number[] = org?.reminder_intervals?.length ? org.reminder_intervals : DEFAULT_INTERVALS;
  const organizationNames = organizationNamesFrom(org);
  const templateByType = new Map((templates || []).map((t: MessageTemplate) => [t.type, t]));
  const todayKey = toDateKey(new Date());
  const due = getDueReminders((occasions || []) as SpecialOccasion[], (sponsors || []) as Sponsor[], intervals);

  let created = 0;

  for (const { occasion, sponsor, daysBefore, occurrenceYear, title, message } of due) {
    const { error: insertError } = await supabase.from('reminders').insert({
      occasion_id: occasion.id,
      sponsor_id: sponsor.id,
      reminder_date: todayKey,
      occurrence_year: occurrenceYear,
      days_before: daysBefore,
      status: 'pending',
    });

    if (insertError) continue; // already exists for this occasion/year/interval

    created += 1;
    await supabase.from('notifications').insert({
      user_id: currentUserId,
      type: 'occasion_reminder',
      title,
      message,
      sponsor_id: sponsor.id,
      occasion_id: occasion.id,
    });

    // On the day itself, send the approved wish automatically if the
    // sponsor has WhatsApp + consent and the API is configured — falls
    // back to a draft message otherwise (handled inside sendWhatsAppMessage).
    if (daysBefore === 0) {
      const templateType = templateTypeFor(occasion);
      const template = templateType ? templateByType.get(templateType) : null;
      if (org?.whatsapp_enabled && template && sponsor.whatsapp && sponsor.whatsapp_consent) {
        const body = renderTemplate(template, {
          sponsor_name: sponsor.preferred_name || sponsor.full_name,
          person_name: occasion.person_name,
        }, organizationNames);
        await sendWhatsAppMessage(sponsor, body, template.id, currentUserId);
      }
    }
  }

  try {
    created += await runMonthlySponsorReminders(currentUserId);
  } catch {
    // Monthly sponsor reminders are optional; never let them block occasion reminders.
  }

  return { created };
}

const RUN_KEY = 'sponsorcare_reminder_engine_last_run';

/** Runs the reminder engine at most once per calendar day per browser. */
export async function runReminderEngineOncePerDay(currentUserId: string): Promise<void> {
  if (typeof window === 'undefined') return;
  const todayKey = toDateKey(new Date());
  try {
    if (window.localStorage.getItem(RUN_KEY) === todayKey) return;
    await runReminderEngine(currentUserId);
    window.localStorage.setItem(RUN_KEY, todayKey);
  } catch {
    // Non-critical background task; a failed run will simply retry on next load.
  }
}

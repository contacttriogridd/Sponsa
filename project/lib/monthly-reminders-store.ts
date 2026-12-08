'use client';

import { supabase } from '@/lib/supabase/client';
import { addDays } from '@/lib/star-days';
import { logMessage } from '@/lib/message-service';
import { whatsappNumber } from '@/lib/phone';
import { notifyDrawerDataChanged } from '@/lib/drawer-store';
import {
  DEFAULT_LUNAR_REMINDER_DAYS, OVERDUE_DAYS, monthOf, reminderPhoneOf,
  type MonthlyReminderRow, type ReminderSponsor,
} from '@/lib/monthly-reminders';
import type { RequestLanguage } from '@/lib/monthly-request';
import type { ReminderChannelKind } from '@/lib/reminder-sender';

export type PanelSponsor = ReminderSponsor & Record<string, unknown>;

const nextMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`;
};

let generatedOn: string | null = null;

/**
 * Creates this month's and next month's reminders (the database never makes
 * duplicates). Runs once per day per browser session on dashboard load; the
 * daily cron does the same on the server. False before migration 00034.
 */
export async function ensureMonthlyReminders(today: string, force = false): Promise<boolean> {
  if (!force && generatedOn === today) return true;
  const month = monthOf(today);
  const results = await Promise.all([
    supabase.rpc('generate_monthly_reminders', { p_month: month }),
    supabase.rpc('generate_monthly_reminders', { p_month: nextMonth(month) }),
  ]);
  if (results.some((r) => r.error)) return false;
  generatedOn = today;
  return true;
}

export interface PanelData {
  ready: boolean;
  rows: MonthlyReminderRow[];
  /** This month's rows (for the Sent / Donation Received counts). */
  monthRows: MonthlyReminderRow[];
  sponsors: PanelSponsor[];
  lunarDays: number;
}

/** Reminders around today (overdue week to two weeks ahead), this month's rows, sponsors and the lunar lead days. */
export async function loadPanel(today: string): Promise<PanelData> {
  const month = monthOf(today);
  const [y, m] = month.split('-').map(Number);
  const [near, mine, { data: sponsors }, { data: org }] = await Promise.all([
    supabase.from('monthly_sponsor_reminders').select('*').gte('due_date', addDays(today, -OVERDUE_DAYS)).lte('due_date', addDays(today, 20)),
    supabase.from('monthly_sponsor_reminders').select('id, monthly_sponsor_id, year, month, due_date, basis, status').eq('year', y).eq('month', m),
    supabase.from('monthly_sponsors').select('*, sponsors(whatsapp, phone)'),
    supabase.from('organization_settings').select('lunar_reminder_days').limit(1).maybeSingle(),
  ]);
  if (near.error) return { ready: false, rows: [], monthRows: [], sponsors: [], lunarDays: DEFAULT_LUNAR_REMINDER_DAYS };
  return {
    ready: true,
    rows: (near.data || []) as MonthlyReminderRow[],
    monthRows: (mine.data || []) as MonthlyReminderRow[],
    sponsors: (sponsors || []) as PanelSponsor[],
    lunarDays: (org as { lunar_reminder_days?: number | null } | null)?.lunar_reminder_days ?? DEFAULT_LUNAR_REMINDER_DAYS,
  };
}

type By = { id?: string | null; name?: string | null };

/**
 * Sent: the month's reminder becomes "sent" with the time and who sent it,
 * and the message is logged like every other message.
 */
export async function markReminderSent(
  row: MonthlyReminderRow, sponsor: ReminderSponsor, by: By,
  extra: { channel: ReminderChannelKind; language: RequestLanguage; message: string },
): Promise<string | null> {
  const { error } = await supabase.from('monthly_sponsor_reminders').update({
    status: 'sent', sent_at: new Date().toISOString(), sent_by: by.id || null, sent_by_name: by.name || null,
    channel: extra.channel, language: extra.language, message: extra.message, send_count: (row.send_count || 0) + 1,
    updated_at: new Date().toISOString(),
  }).eq('id', row.id).neq('status', 'donated');
  if (error) return error.message;
  const phone = reminderPhoneOf(sponsor);
  await logMessage({
    sponsorId: sponsor.sponsor_id || null, sponsorName: sponsor.name, sponsorPhone: phone, monthlySponsorId: sponsor.id, sponsorCategory: 'monthly',
    messageType: 'sponsorship_request', typeLabel: `Monthly Reminder – ${row.due_date.slice(0, 7)}`, relatedEventId: `mspay:${sponsor.id}`,
    occurrenceDate: row.due_date, messageText: extra.message, recipient: 'sponsor', recipientPhone: whatsappNumber(phone),
    channel: extra.channel === 'cloud_api' ? 'whatsapp_api' : 'whatsapp_link', status: extra.channel === 'cloud_api' ? 'sent' : 'opened', language: extra.language, by,
  }).catch(() => null);
  notifyDrawerDataChanged();
  return null;
}

'use client';

import { supabase } from '@/lib/supabase/client';
import { addDays } from '@/lib/star-days';
import { logMessage } from '@/lib/message-service';
import { whatsappNumber } from '@/lib/phone';
import { notifyDrawerDataChanged } from '@/lib/drawer-store';
import { DEFAULT_LUNAR_REMINDER_DAYS } from '@/lib/monthly-reminders';
import { OVERDUE_WINDOW, generateWindow, endOfMonth, leadDaysFrom, type LeadDays, type DueContact, type DueReminderRow, type DueStatus } from '@/lib/reminders-due';
import type { ChannelKind } from '@/lib/reminder-sender';

export { endOfNextMonth, endOfMonth } from '@/lib/reminders-due';

let generatedOn: string | null = null;

/**
 * Creates any missing reminders from two weeks ago to the end of next month
 * (the database never makes duplicates). Once per day per browser session;
 * the 6:00 AM IST cron does the same. False before migration 00036.
 */
export async function ensureDueReminders(today: string, force = false): Promise<boolean> {
  if (!force && generatedOn === today) return true;
  const { error } = await supabase.rpc('generate_due_reminders', generateWindow(today));
  if (error) return false;
  generatedOn = today;
  return true;
}

export interface DueContactFull extends DueContact {
  /** For the request message builder. */
  monthly_sponsor?: Record<string, unknown>;
}

export interface DuePanelData {
  ready: boolean;
  rows: DueReminderRow[];
  contacts: DueContactFull[];
  lunarDays: number;
  /** Settings → Lead days per type (migration 00037). */
  leadDays: LeadDays;
  /** This month: counts by status. */
  month: Record<DueStatus, number>;
}

type MonthlyRow = { id: string; name: string; phone: string | null; monthly_amount: number | null; payment_day: number | null; status: string; deleted_at?: string | null; sponsor_id?: string | null; sponsors?: { whatsapp?: string | null; phone?: string | null } | null };
type RegularRow = { id: string; full_name: string; preferred_name?: string | null; phone: string | null; whatsapp: string | null; status: string | null; sponsorship_amount?: number | null };

/** Monthly and regular sponsors as reminder contacts. */
export function contactsFrom(monthly: MonthlyRow[], regular: RegularRow[]): DueContactFull[] {
  return [
    ...monthly.map((m) => ({
      id: m.id, kind: 'monthly' as const, name: m.name, phone: m.phone || m.sponsors?.whatsapp || m.sponsors?.phone || null,
      monthly_amount: m.monthly_amount, payment_day: m.payment_day, status: m.status, deleted_at: m.deleted_at, sponsor_id: m.sponsor_id || null,
      monthly_sponsor: m as unknown as Record<string, unknown>,
    })),
    ...regular.map((s) => ({
      id: s.id, kind: 'regular' as const, name: s.preferred_name?.trim() || s.full_name, phone: s.whatsapp || s.phone,
      monthly_amount: s.sponsorship_amount ?? null, payment_day: null, status: s.status || 'active', sponsor_id: s.id,
    })),
  ];
}

export async function loadDuePanel(today: string): Promise<DuePanelData> {
  const monthFrom = `${today.slice(0, 7)}-01`;
  const [near, mine, { data: monthly }, { data: regular }, { data: org }] = await Promise.all([
    supabase.from('due_reminders').select('*').gte('due_date', addDays(today, -OVERDUE_WINDOW)).lte('due_date', addDays(today, 31)),
    supabase.from('due_reminders').select('status').gte('due_date', monthFrom).lte('due_date', endOfMonth(today)),
    supabase.from('monthly_sponsors').select('*, sponsors!monthly_sponsors_sponsor_id_fkey(whatsapp, phone)'),
    supabase.from('sponsors').select('id, full_name, preferred_name, phone, whatsapp, status, sponsorship_amount'),
    supabase.from('organization_settings').select('*').limit(1).maybeSingle(),
  ]);
  const empty = { pending: 0, sent: 0, donated: 0, skipped: 0 };
  if (near.error) return { ready: false, rows: [], contacts: [], lunarDays: DEFAULT_LUNAR_REMINDER_DAYS, leadDays: {}, month: empty };
  const month = { ...empty };
  for (const r of (mine.data || []) as { status: DueStatus }[]) month[r.status]++;
  return {
    ready: true,
    rows: (near.data || []) as DueReminderRow[],
    contacts: contactsFrom((monthly || []) as MonthlyRow[], (regular || []) as RegularRow[]),
    lunarDays: (org as { lunar_reminder_days?: number | null } | null)?.lunar_reminder_days ?? DEFAULT_LUNAR_REMINDER_DAYS,
    leadDays: leadDaysFrom((org as { lead_days?: unknown } | null)?.lead_days),
    month,
  };
}

type By = { id?: string | null; name?: string | null };

/** Sent (from the app, or "Mark sent" for one sent outside it): time and who; logged like every message. */
export async function markDueSent(row: DueReminderRow, contact: DueContact, by: By, extra: { channel: ChannelKind | 'manual'; language?: string; message?: string }): Promise<string | null> {
  const { error } = await supabase.from('due_reminders').update({
    status: 'sent', sent_at: new Date().toISOString(), sent_by: by.id || null, sent_by_name: by.name || null,
    channel: extra.channel, language: extra.language || null, message: extra.message || null, send_count: (row.send_count || 0) + 1,
    updated_at: new Date().toISOString(),
  }).eq('id', row.id).in('status', ['pending', 'sent']);
  if (error) return error.message;
  if (extra.message && extra.channel !== 'manual') {
    await logMessage({
      sponsorId: contact.kind === 'regular' ? contact.id : contact.sponsor_id || null, sponsorName: contact.name, sponsorPhone: contact.phone,
      monthlySponsorId: contact.kind === 'monthly' ? contact.id : undefined, sponsorCategory: contact.kind === 'monthly' ? 'monthly' : undefined,
      messageType: 'sponsorship_request', typeLabel: `Reminder – ${row.reason_label || row.reason_key} – ${row.due_date}`,
      relatedEventId: row.occasion_id ? `occ:${row.occasion_id}` : `due:${row.id}`, occasionId: row.occasion_id || undefined,
      occurrenceDate: row.due_date, messageText: extra.message, recipient: 'sponsor', recipientPhone: whatsappNumber(row.recipient_phone?.trim() || contact.phone),
      channel: extra.channel === 'cloud_api' ? 'whatsapp_api' : 'whatsapp_link', status: extra.channel === 'cloud_api' ? 'sent' : 'opened',
      language: extra.language as never, alert: { kind: 'reminder', event: row.reason_label || row.reason_key, date: row.due_date }, by,
    }).catch(() => null);
  }
  notifyDrawerDataChanged();
  return null;
}

export async function markDueSkipped(row: DueReminderRow, by: By): Promise<string | null> {
  const { error } = await supabase.from('due_reminders').update({
    status: 'skipped', skipped_at: new Date().toISOString(), skipped_by_name: by.name || null, updated_at: new Date().toISOString(),
  }).eq('id', row.id).eq('status', 'pending');
  notifyDrawerDataChanged();
  return error ? error.message : null;
}

// ---------------------------------------------------------------- day cards (B5)

export interface DayStatusData {
  reminders: { id: string; owner_id: string; reason_key: string; due_date: string; status: string }[];
  donations: { monthly_sponsor_id: string | null; sponsor_id: string | null; occasion_date: string | null; donation_date: string; received: boolean | null }[];
}

/** Reminders and donations between two dates, for the Pending / Sent / Received status on day cards. */
export async function loadDayStatusData(from: string, to: string): Promise<DayStatusData> {
  const [r, d] = await Promise.all([
    supabase.from('due_reminders').select('id, owner_id, reason_key, due_date, status').gte('due_date', from).lte('due_date', to),
    supabase.from('donations').select('*').or(`and(donation_date.gte.${from},donation_date.lte.${to}),and(occasion_date.gte.${from},occasion_date.lte.${to})`),
  ]);
  return {
    reminders: (r.error ? [] : r.data || []) as DayStatusData['reminders'],
    donations: ((d.error ? [] : d.data || []) as Record<string, unknown>[]).map((x) => ({
      monthly_sponsor_id: (x.monthly_sponsor_id as string) || null, sponsor_id: (x.sponsor_id as string) || null,
      occasion_date: (x.occasion_date as string) || null, donation_date: x.donation_date as string,
      received: x.received === undefined ? null : (x.received as boolean),
    })),
  };
}

export interface DayTarget {
  ownerId: string;
  kind: 'monthly' | 'regular';
  date: string;
  reasonKey: string;
  reasonLabel: string;
  observanceId?: string | null;
  occasionId?: string | null;
  beneficiaryName?: string | null;
  beneficiaryMemberId?: string | null;
  beneficiaryRelation?: string | null;
}

/** The sponsor as a reminder contact (with the monthly sponsor row for the request message). */
export async function loadContact(id: string, kind: 'monthly' | 'regular'): Promise<DueContactFull | null> {
  if (kind === 'monthly') {
    const { data } = await supabase.from('monthly_sponsors').select('*, sponsors!monthly_sponsors_sponsor_id_fkey(whatsapp, phone)').eq('id', id).maybeSingle();
    return data ? contactsFrom([data as MonthlyRow], [])[0] : null;
  }
  const { data } = await supabase.from('sponsors').select('id, full_name, preferred_name, phone, whatsapp, status, sponsorship_amount').eq('id', id).maybeSingle();
  return data ? contactsFrom([], [data as RegularRow])[0] : null;
}

/**
 * The reminder for a sponsor on a card's date — the one the generator made,
 * or a new one (every monthly sponsor is on every Amavasai / Pournami card,
 * not only those with a plan). Never a duplicate: same unique key.
 */
export async function ensureDayReminder(t: DayTarget, amount: number | null): Promise<{ row: DueReminderRow | null; error: string | null }> {
  // Same key as the generator: family member id, else the lower-case name, else ''.
  const key = t.beneficiaryMemberId || (t.beneficiaryName || '').trim().toLowerCase();
  const find = () => (t.occasionId
    ? supabase.from('due_reminders').select('*').eq('occasion_id', t.occasionId).eq('due_date', t.date).limit(1).maybeSingle()
    : supabase.from('due_reminders').select('*').eq('owner_id', t.ownerId).eq('reason_key', t.reasonKey).eq('beneficiary_key', key).eq('due_date', t.date).maybeSingle());
  const found = await find();
  if (found.error) return { row: null, error: found.error.message };
  if (found.data) return { row: found.data as DueReminderRow, error: null };
  const { error } = await supabase.from('due_reminders').insert({
    owner_id: t.ownerId,
    monthly_sponsor_id: t.kind === 'monthly' ? t.ownerId : null,
    sponsor_id: t.kind === 'regular' ? t.ownerId : null,
    reason_key: t.reasonKey, reason_label: t.reasonLabel, observance_id: t.observanceId || null, occasion_id: t.occasionId || null,
    beneficiary_name: t.beneficiaryName || null, beneficiary_member_id: t.beneficiaryMemberId || null, beneficiary_relation: t.beneficiaryRelation || null, beneficiary_key: key, due_date: t.date, amount,
  });
  if (error && error.code !== '23505') return { row: null, error: error.message };
  const again = await find();
  return { row: (again.data as DueReminderRow) || null, error: again.error?.message || null };
}

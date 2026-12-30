'use client';

import { supabase } from '@/lib/supabase/client';
import { notifyDrawerDataChanged } from '@/lib/drawer-store';
import { CHANNEL_LABELS, MESSAGE_TYPE_LABELS } from '@/lib/messaging';
import type { MessageLog, MessageType } from '@/lib/types';
import { alertTypeParts, defaultAlertKind, type AdminAlertInfo } from '@/lib/admin-alert';
import { startAdminAlert, type AlertLog } from '@/lib/admin-alert-client';

/**
 * All message sending and logging. Manual mode opens a wa.me link and logs
 * "opened" until the employee confirms; Automatic mode goes through the server
 * API route. Screens call this, so switching modes needs no UI changes.
 */

export interface LogInput {
  sponsorId?: string | null;
  sponsorName?: string | null;
  sponsorPhone?: string | null;
  messageType: MessageType;
  typeLabel?: string | null;
  relatedEventId?: string | null;
  relatedDonationId?: string | null;
  occasionId?: string | null;
  occasionType?: string | null;
  monthlySponsorId?: string | null;
  festivalKey?: string | null;
  festivalYear?: number | null;
  sponsorCategory?: 'general' | 'monthly' | null;
  language?: 'en' | 'ta' | 'both' | null;
  occurrenceDate: string;
  messageText: string;
  recipient: 'sponsor' | 'admin';
  recipientPhone?: string | null;
  channel: MessageLog['channel'];
  status: MessageLog['status'];
  errorMessage?: string | null;
  providerMessageId?: string | null;
  adminNotified?: boolean;
  /**
   * Sponsor messages: what the admin alert's Type line says (default: from the message
   * type and its name). false = no admin alert for this message (unticked in the dialog).
   */
  alert?: AdminAlertInfo | false;
  by?: { id?: string | null; name?: string | null };
}

const PENDING_KEY = 'vp_pending_messages';

export interface PendingMessage {
  id: string;
  label: string;
  openedAt: number;
}

const listeners = new Set<() => void>();

// Kept in storage: a phone may reload the page when returning from WhatsApp.
export function getPendingMessages(): PendingMessage[] {
  try {
    return JSON.parse(window.localStorage.getItem(PENDING_KEY) || '[]');
  } catch {
    return [];
  }
}

function setPending(list: PendingMessage[]) {
  try {
    window.localStorage.setItem(PENDING_KEY, JSON.stringify(list));
  } catch {
    // Storage unavailable: the entry stays "opened" in the Message Log.
  }
  listeners.forEach((l) => l());
}

export function subscribePending(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Timeline entry, last contact and donation status, once a sponsor message has really gone. */
async function applySponsorEffects(log: MessageLog) {
  if (log.recipient !== 'sponsor') return;
  const via = CHANNEL_LABELS[log.channel];
  const now = new Date().toISOString();
  const jobs: PromiseLike<unknown>[] = [];
  if (log.sponsor_id) {
    const thanks = log.message_type === 'donation_thanks';
    jobs.push(supabase.from('interactions').insert({
      sponsor_id: log.sponsor_id,
      type: log.channel === 'email' ? 'email' : log.channel.startsWith('whatsapp') ? 'whatsapp' : 'other',
      summary: `${thanks ? 'Thank-you message' : log.type_label || MESSAGE_TYPE_LABELS[log.message_type]} sent via ${via}`,
      details: log.message_text,
      interaction_date: now,
      conducted_by: log.sent_by,
    }));
    jobs.push(supabase.from('sponsors').update({ last_contact_date: now.split('T')[0] }).eq('id', log.sponsor_id));
  }
  if (log.related_donation_id) {
    jobs.push(supabase.from('donations').update({
      thank_you_sent: true,
      thank_you_sent_at: now,
      thank_you_channel: log.channel.startsWith('whatsapp') ? 'whatsapp' : log.channel,
    }).eq('id', log.related_donation_id));
  }
  await Promise.all(jobs);
}

/** Admin alert columns (migration 00043) for a sponsor message. */
function alertColumns(input: LogInput): Record<string, unknown> {
  if (input.recipient !== 'sponsor') return {};
  if (input.alert === false) return { admin_alert_status: 'off' };
  const info: AdminAlertInfo = input.alert || { kind: defaultAlertKind(input.messageType), label: input.typeLabel || MESSAGE_TYPE_LABELS[input.messageType] };
  const parts = alertTypeParts(info);
  return { alert_kind: info.kind, alert_type_name: parts.name, alert_type_details: parts.details || null, admin_alert_status: 'pending' };
}

/** Before migration 00043 the alert columns don't exist: log without them (no alert) rather than lose the message. */
const missingColumn = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === 'PGRST204' || e.code === '42703' || /alert_kind|alert_type|admin_alert/.test(e.message || ''));

export async function logMessage(input: LogInput): Promise<MessageLog | null> {
  const row = {
    sponsor_id: input.sponsorId || null,
    sponsor_name: input.sponsorName || null,
    sponsor_phone: input.sponsorPhone || null,
    message_type: input.messageType,
    type_label: input.typeLabel || null,
    related_event_id: input.relatedEventId || null,
    related_donation_id: input.relatedDonationId || null,
    occasion_id: input.occasionId || null,
    occasion_type: input.occasionType || null,
    // Column from migration 00019; sent whenever known, so a monthly sponsorship request is linked to its sponsor.
    ...(input.monthlySponsorId ? { monthly_sponsor_id: input.monthlySponsorId } : {}),
    ...(input.festivalKey ? {
      festival_key: input.festivalKey,
      festival_year: input.festivalYear,
      sponsor_category: input.sponsorCategory,
      language: input.language,
    } : {}),
    occurrence_date: input.occurrenceDate,
    message_text: input.messageText,
    recipient: input.recipient,
    recipient_phone: input.recipientPhone || null,
    channel: input.channel,
    status: input.status,
    error_message: input.errorMessage || null,
    provider_message_id: input.providerMessageId || null,
    admin_notified: input.adminNotified || false,
    sent_by: input.by?.id || null,
    sent_by_name: input.by?.name || null,
  };
  let { data, error } = await supabase.from('message_logs').insert({ ...row, ...alertColumns(input) }).select().single();
  if (missingColumn(error)) ({ data, error } = await supabase.from('message_logs').insert(row).select().single());
  if (error) return null;
  const log = data as MessageLog;
  if (log.status === 'sent') {
    await applySponsorEffects(log);
    void startAdminAlert(log as AlertLog);
  }
  if (log.status === 'opened') {
    const who = log.recipient === 'admin' ? 'the admin' : log.sponsor_name || 'the sponsor';
    setPending([...getPendingMessages(), { id: log.id, label: `${log.type_label || MESSAGE_TYPE_LABELS[log.message_type]} to ${who}`, openedAt: Date.now() }]);
  }
  notifyDrawerDataChanged();
  return log;
}

/** Answer to "Did you send the message?": Yes marks it sent, No removes the entry. */
export async function resolvePending(id: string, sent: boolean): Promise<void> {
  setPending(getPendingMessages().filter((p) => p.id !== id));
  await confirmMessage(id, sent);
}

export async function confirmMessage(id: string, sent: boolean): Promise<void> {
  if (sent) {
    const { data } = await supabase.from('message_logs').update({ status: 'sent' }).eq('id', id).select().maybeSingle();
    if (data) {
      await applySponsorEffects(data as MessageLog);
      void startAdminAlert(data as AlertLog);
    }
  } else {
    await supabase.from('message_logs').delete().eq('id', id);
  }
  setPending(getPendingMessages().filter((p) => p.id !== id));
  notifyDrawerDataChanged();
}

export async function markAdminNotified(id: string): Promise<void> {
  await supabase.from('message_logs').update({ admin_notified: true }).eq('id', id);
}

export interface ApiSendResult {
  configured: boolean;
  success: boolean;
  messageId?: string;
  error?: string;
}

/** Automatic mode: sends through the server route, which holds the API credentials. */
export async function sendViaApi(phone: string, message: string): Promise<ApiSendResult> {
  try {
    const { data } = await supabase.auth.getSession();
    const response = await fetch('/api/whatsapp/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {}),
      },
      body: JSON.stringify({ phone, message }),
    });
    const result = await response.json();
    return { configured: !!result.configured, success: !!result.success, messageId: result.messageId, error: result.error };
  } catch {
    return { configured: true, success: false, error: 'Network error.' };
  }
}

'use client';

import { supabase } from '@/lib/supabase/client';
import { messagingSettingsFrom, MESSAGE_TYPE_LABELS, type SendMode } from '@/lib/messaging';
import { normalizePhone } from '@/lib/phone';
import {
  activeRecipients, adminAlertSettingsFrom, alertValuesFromLog, fillAdminAlert, isAlertTypeOn,
  type AdminAlertSettings, type AdminRecipient,
} from '@/lib/admin-alert';
import type { MessageLog } from '@/lib/types';

/**
 * The one place an admin alert starts: called whenever a sponsor message becomes
 * "sent" (logged as sent, or confirmed after a WhatsApp link). Automatic mode asks
 * the server to send it; manual mode queues a "Notify admin" step, shown by
 * MessageConfirmHost, that opens WhatsApp with the alert filled in.
 */

export type AlertLog = MessageLog & {
  alert_kind?: string | null; alert_type_name?: string | null; alert_type_details?: string | null;
  admin_alert_status?: string | null; admin_alert_error?: string | null;
};

interface AlertContext { settings: AdminAlertSettings; sendMode: SendMode }
let cache: Promise<AlertContext> | null = null;
export function loadAdminAlertContext(): Promise<AlertContext> {
  cache ??= (async () => {
    const { data } = await supabase.from('organization_settings').select('*').limit(1).maybeSingle();
    const messaging = messagingSettingsFrom(data);
    return { settings: adminAlertSettingsFrom(data, { name: messaging.adminName, phone: messaging.adminNumber }), sendMode: messaging.sendMode };
  })();
  cache.catch(() => { cache = null; });
  return cache;
}
export function clearAdminAlertContext() { cache = null; }

export const adminAlertText = (log: AlertLog, settings: AdminAlertSettings) =>
  fillAdminAlert(settings.template, alertValuesFromLog(log, MESSAGE_TYPE_LABELS[log.message_type]));

// ---------------------------------------------------------------- events

export interface AlertEvent { logId: string; status: 'sent' | 'failed' | 'queued' | 'off' | 'busy'; error?: string | null }
const eventListeners = new Set<(e: AlertEvent) => void>();
export function subscribeAdminAlerts(listener: (e: AlertEvent) => void): () => void {
  eventListeners.add(listener);
  return () => { eventListeners.delete(listener); };
}
const emit = (e: AlertEvent) => eventListeners.forEach((l) => l(e));

// ---------------------------------------------------------------- manual queue (kept across reloads)

const QUEUE_KEY = 'vp_admin_alerts';
export interface QueuedAlert { logId: string; label: string; text: string; recipients: AdminRecipient[]; done: string[] }
const queueListeners = new Set<() => void>();

export function getAlertQueue(): QueuedAlert[] {
  try { return JSON.parse(window.localStorage.getItem(QUEUE_KEY) || '[]'); } catch { return []; }
}
function setQueue(list: QueuedAlert[]) {
  try { window.localStorage.setItem(QUEUE_KEY, JSON.stringify(list)); } catch { /* the alert can still be sent from the Message Log */ }
  queueListeners.forEach((l) => l());
}
export function subscribeAlertQueue(listener: () => void): () => void {
  queueListeners.add(listener);
  return () => { queueListeners.delete(listener); };
}

async function setStatus(logId: string, status: string, error: string | null = null) {
  await supabase.from('message_logs').update({
    admin_alert_status: status, admin_alert_error: error, admin_alert_at: new Date().toISOString(), ...(status === 'sent' ? { admin_notified: true } : {}),
  }).eq('id', logId);
}

// ---------------------------------------------------------------- start

const inFlight = new Set<string>();

/**
 * Starts the admin alert for a sent sponsor message. Does nothing for admin
 * messages, messages logged before migration 00043, or one already alerted.
 * `force` (Resend to admin) also retries a failed or skipped alert.
 */
export async function startAdminAlert(log: AlertLog, opts: { force?: boolean } = {}): Promise<void> {
  if (log.recipient !== 'sponsor' || (log.status !== 'sent' && log.status !== 'delivered')) return;
  // "Copy" only copies the text: no alert until staff send it from the Message Log (Notify admin).
  if (log.channel === 'copy' && !opts.force) return;
  const state = log.admin_alert_status;
  const allowed = state === 'pending' || (opts.force && (state === 'failed' || state === 'skipped'));
  if (!allowed || inFlight.has(log.id)) return;
  inFlight.add(log.id);
  try {
    const { settings, sendMode } = await loadAdminAlertContext();
    if (!isAlertTypeOn(settings, log.alert_kind)) { await setStatus(log.id, 'off'); emit({ logId: log.id, status: 'off' }); return; }
    if (sendMode === 'automatic') {
      const result = await requestServerAlert(log.id);
      emit({ logId: log.id, ...result });
      return;
    }
    const recipients = activeRecipients(settings);
    if (!recipients.length) {
      await setStatus(log.id, 'failed', 'No admin number is set (Settings → Admin Notifications).');
      emit({ logId: log.id, status: 'failed', error: 'No admin number is set (Settings → Admin Notifications).' });
      return;
    }
    if (!getAlertQueue().some((q) => q.logId === log.id)) {
      setQueue([...getAlertQueue(), {
        logId: log.id, label: `${log.alert_type_name || log.type_label || MESSAGE_TYPE_LABELS[log.message_type]} to ${log.sponsor_name || 'the sponsor'}`,
        text: adminAlertText(log, settings), recipients, done: [],
      }]);
    }
    emit({ logId: log.id, status: 'queued' });
  } finally {
    inFlight.delete(log.id);
  }
}

async function requestServerAlert(logId: string): Promise<{ status: 'sent' | 'failed' | 'off' | 'busy'; error?: string | null }> {
  try {
    const { data } = await supabase.auth.getSession();
    const response = await fetch('/api/admin-alert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {}) },
      body: JSON.stringify({ logId }),
    });
    const result = await response.json().catch(() => ({}));
    if (result.status === 'sent' || result.status === 'off') return { status: result.status };
    if (result.status === 'failed') return { status: 'failed', error: result.error };
    // Already sent, or another tap is sending it right now: nothing more to do here.
    if (response.ok) return { status: 'busy' };
    return { status: 'failed', error: result.error || 'Admin alert could not be sent.' };
  } catch {
    await setStatus(logId, 'failed', 'Network error.');
    return { status: 'failed', error: 'Network error.' };
  }
}

/** Resend to admin: reads the message again and retries its alert. */
export async function resendAdminAlert(logId: string): Promise<void> {
  const { data } = await supabase.from('message_logs').select('*').eq('id', logId).maybeSingle();
  if (data) await startAdminAlert(data as AlertLog, { force: true });
}

/**
 * Manual mode: staff opened WhatsApp to one admin with the alert. Recorded once
 * per admin number (the database refuses a second); when every admin is done,
 * the sponsor message is marked notified and leaves the queue.
 */
export async function markAlertOpened(entry: QueuedAlert, recipient: AdminRecipient, by: { id?: string | null; name?: string | null }) {
  const wa = normalizePhone(recipient.phone)?.waDigits || recipient.phone;
  const { data: log } = await supabase.from('message_logs').select('*').eq('id', entry.logId).maybeSingle();
  const l = log as AlertLog | null;
  await supabase.from('message_logs').insert({
    sponsor_id: l?.sponsor_id || null, sponsor_name: l?.sponsor_name || null, sponsor_phone: l?.sponsor_phone || null,
    ...(l?.monthly_sponsor_id ? { monthly_sponsor_id: l.monthly_sponsor_id } : {}),
    message_type: 'admin_notification', type_label: `Admin alert to ${recipient.name}: ${l?.alert_type_name || l?.type_label || 'Message'}`,
    related_event_id: l?.related_event_id || null, related_donation_id: l?.related_donation_id || null,
    occurrence_date: l?.occurrence_date || new Date().toISOString().slice(0, 10),
    message_text: entry.text, recipient: 'admin', recipient_phone: wa, channel: 'whatsapp_link', status: 'sent',
    admin_alert_for: entry.logId, sent_by: by.id || null, sent_by_name: by.name || null,
  });
  const queue = getAlertQueue();
  const current = queue.find((q) => q.logId === entry.logId);
  if (!current) return;
  const done = Array.from(new Set([...current.done, wa]));
  const finished = current.recipients.every((r) => done.includes(normalizePhone(r.phone)?.waDigits || r.phone));
  setQueue(finished ? queue.filter((q) => q.logId !== entry.logId) : queue.map((q) => (q.logId === entry.logId ? { ...q, done } : q)));
  if (finished) { await setStatus(entry.logId, 'sent'); emit({ logId: entry.logId, status: 'sent' }); }
}

/** "Skip": no alert for this message now; "Resend to admin" in the Message Log can still send it. */
export async function skipQueuedAlert(logId: string) {
  setQueue(getAlertQueue().filter((q) => q.logId !== logId));
  await setStatus(logId, 'skipped');
}

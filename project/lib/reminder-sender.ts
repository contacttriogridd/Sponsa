'use client';

/**
 * How a monthly reminder is delivered. Every send goes through sendReminder(),
 * so switching from one-tap links to fully automatic sending changes nothing
 * in the dashboard panel.
 *
 *   'link'      — opens WhatsApp (api.whatsapp.com/send, digits-only number,
 *                 message pre-filled); the user taps Send. Works today, free.
 *   'cloud_api' — sends from the server through the WhatsApp Business Cloud
 *                 API (/api/whatsapp/send), no tap needed. Used when Settings →
 *                 WhatsApp send mode is "Automatic" and the API is configured.
 *
 * TODO(whatsapp-cloud-api): fully automatic monthly reminders (sent by the
 * cron with nobody at the dashboard) need the WhatsApp Business Cloud API
 * with an APPROVED message template ("monthly_reminder", Tamil + English,
 * variables: sponsor name, amount, month, payment details). WhatsApp only
 * delivers free-form text inside a 24-hour customer-service window, so a
 * business-initiated reminder must use a template message
 * (type: "template"). When the template is approved: add a template sender
 * here and call it from app/api/cron/reminders for the rows due today.
 */

import { buildWhatsAppLink } from '@/lib/phone';
import { sendViaApi } from '@/lib/message-service';
import type { SendMode } from '@/lib/messaging';

export type ReminderChannelKind = 'link' | 'cloud_api';
export type ChannelKind = ReminderChannelKind;

export interface ReminderSendResult {
  ok: boolean;
  channel: ReminderChannelKind;
  /** Cloud API not configured: fall back to a link. */
  notConfigured?: boolean;
  error?: string;
}

export function channelFor(sendMode: SendMode): ReminderChannelKind {
  return sendMode === 'automatic' ? 'cloud_api' : 'link';
}

/**
 * Sends one reminder. For 'link', call from a click handler (browsers only
 * open WhatsApp from a user action); `win` is a window opened beforehand when
 * the click had to await something first.
 */
export async function sendReminder(kind: ReminderChannelKind, phone: string, message: string, win?: Window | null): Promise<ReminderSendResult> {
  if (kind === 'cloud_api') {
    const r = await sendViaApi(phone, message);
    if (r.success) return { ok: true, channel: 'cloud_api' };
    if (!r.configured) return { ok: false, channel: 'cloud_api', notConfigured: true, error: 'The WhatsApp API is not configured.' };
    return { ok: false, channel: 'cloud_api', error: r.error || 'WhatsApp API send failed.' };
  }
  const url = buildWhatsAppLink(phone, message);
  if (!url) return { ok: false, channel: 'link', error: 'Invalid phone number.' };
  if (win && !win.closed) win.location.href = url;
  else window.open(url, '_blank', 'noopener');
  return { ok: true, channel: 'link' };
}

/**
 * The one entry point for sending a message to a sponsor from the app's
 * screens. The channel comes from Settings → WhatsApp send mode
 * ("Manual" = WhatsApp link, one tap; "Automatic" = WhatsApp Business Cloud
 * API). Screens never build links or call the API themselves.
 */
export function sendMessage(sendMode: SendMode, phone: string, message: string, win?: Window | null): Promise<ReminderSendResult> {
  return sendReminder(channelFor(sendMode), phone, message, win);
}

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { sendWhatsAppText, whatsappApiConfig } from '@/lib/whatsapp-server';
import { activeRecipients, adminAlertSettingsFrom, alertValuesFromLog, fillAdminAlert, isAlertTypeOn } from '@/lib/admin-alert';
import { messagingSettingsFrom, MESSAGE_TYPE_LABELS } from '@/lib/messaging';
import { normalizePhone } from '@/lib/phone';
import type { MessageLog } from '@/lib/types';

export const dynamic = 'force-dynamic';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
/** A "sending" claim older than this is treated as stuck and may be taken again. */
const STALE_MS = 5 * 60_000;

type AlertLog = MessageLog & { alert_kind?: string | null; alert_type_name?: string | null; alert_type_details?: string | null; admin_alert_status?: string | null; admin_alert_at?: string | null };

/**
 * Automatic mode: sends the admin alert for one sponsor message that has been
 * sent. Runs as the signed-in admin / staff member (their RLS), so it can only
 * alert about messages in this app. Safe to call more than once: the message is
 * claimed first, and admins who already got the alert are skipped.
 */
export async function POST(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader) return NextResponse.json({ error: 'Not authenticated.' }, { status: 401 });
  const supabase = createClient(supabaseUrl, supabaseAnonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: userData } = await supabase.auth.getUser();
  if (!userData?.user) return NextResponse.json({ error: 'Not authenticated.' }, { status: 401 });
  const { data: appUser } = await supabase.from('app_users').select('role, active, full_name, email').eq('id', userData.user.id).maybeSingle();
  if (!appUser?.active || !['admin', 'collector'].includes(appUser.role)) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const { logId } = await request.json().catch(() => ({}));
  if (!logId || typeof logId !== 'string') return NextResponse.json({ error: 'Missing logId.' }, { status: 400 });

  const { data: found, error: readError } = await supabase.from('message_logs').select('*').eq('id', logId).maybeSingle();
  if (readError) return NextResponse.json({ error: readError.message }, { status: 500 });
  const log = found as AlertLog | null;
  if (!log || log.recipient !== 'sponsor') return NextResponse.json({ error: 'Message not found.' }, { status: 404 });
  // Only after the sponsor's message has really gone.
  if (log.status !== 'sent' && log.status !== 'delivered') return NextResponse.json({ status: 'not_sent' });

  // Claim it: only one request at a time can move it to "sending".
  const staleBefore = new Date(Date.now() - STALE_MS).toISOString();
  const { data: claimed } = await supabase.from('message_logs')
    .update({ admin_alert_status: 'sending', admin_alert_at: new Date().toISOString() })
    .eq('id', logId)
    .or(`admin_alert_status.in.(pending,failed,skipped),and(admin_alert_status.eq.sending,admin_alert_at.lt.${staleBefore})`)
    .select('id');
  if (!claimed?.length) return NextResponse.json({ status: log.admin_alert_status || 'none' });

  const { data: org } = await supabase.from('organization_settings').select('*').limit(1).maybeSingle();
  const messaging = messagingSettingsFrom(org);
  const settings = adminAlertSettingsFrom(org, { name: messaging.adminName, phone: messaging.adminNumber });
  const finish = async (status: string, error: string | null) => {
    await supabase.from('message_logs').update({ admin_alert_status: status, admin_alert_error: error, admin_alert_at: new Date().toISOString(), ...(status === 'sent' ? { admin_notified: true } : {}) }).eq('id', logId);
    return NextResponse.json({ status, error });
  };

  if (!isAlertTypeOn(settings, log.alert_kind)) return finish('off', null);
  const recipients = activeRecipients(settings);
  if (!recipients.length) return finish('failed', 'No admin number is set (Settings → Admin Notifications).');
  if (!whatsappApiConfig()) return finish('failed', 'The WhatsApp API is not configured.');

  const text = fillAdminAlert(settings.template, alertValuesFromLog(log, MESSAGE_TYPE_LABELS[log.message_type]));
  const { data: done } = await supabase.from('message_logs').select('recipient_phone').eq('admin_alert_for', logId).in('status', ['sent', 'delivered']);
  const already = new Set((done || []).map((d) => d.recipient_phone));
  const errors: string[] = [];
  for (const r of recipients) {
    const wa = normalizePhone(r.phone)!.waDigits;
    if (already.has(wa)) continue;
    const result = await sendWhatsAppText(wa, text);
    await supabase.from('message_logs').insert({
      sponsor_id: log.sponsor_id, sponsor_name: log.sponsor_name, sponsor_phone: log.sponsor_phone,
      ...(log.monthly_sponsor_id ? { monthly_sponsor_id: log.monthly_sponsor_id } : {}),
      message_type: 'admin_notification', type_label: `Admin alert to ${r.name}: ${log.alert_type_name || log.type_label || MESSAGE_TYPE_LABELS[log.message_type]}`,
      related_event_id: log.related_event_id, related_donation_id: log.related_donation_id, occurrence_date: log.occurrence_date,
      message_text: text, recipient: 'admin', recipient_phone: wa, channel: 'whatsapp_api',
      status: result.success ? 'sent' : 'failed', error_message: result.error || null, provider_message_id: result.messageId || null,
      admin_alert_for: logId, sent_by: userData.user.id, sent_by_name: appUser.full_name || appUser.email,
    });
    if (!result.success) errors.push(`${r.name}: ${result.error || 'send failed'}`);
  }
  return finish(errors.length ? 'failed' : 'sent', errors.length ? errors.join('; ') : null);
}

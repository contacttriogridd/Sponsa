import { normalizePhone } from '@/lib/phone';
import type { MessageType } from '@/lib/types';

/**
 * The admin alert sent after every message to a sponsor ("🔔 VP TRUST – Message Sent").
 * Pure (no Supabase): used by the app, the /api/admin-alert route and the tests.
 *
 * To add a message type: add it to ADMIN_ALERT_TYPES and, if its Type line needs
 * details, a case in alertTypeParts(). Settings, toggles and sending pick it up.
 */

export const ADMIN_ALERT_TYPES = [
  { kind: 'donation_thanks', label: 'Donation thanks', example: 'Donation Thanks – Food (₹1,200 · 30 Dec 2026 · Food)' },
  { kind: 'birthday', label: 'Birthday wishes', example: 'Birthday Wishes (Priya, Daughter)' },
  { kind: 'star_day', label: 'Star day wishes', example: 'Star Day Wishes (Priya, Daughter)' },
  { kind: 'anniversary', label: 'Anniversary wishes', example: 'Anniversary Wishes' },
  { kind: 'memorial', label: 'Memorial messages', example: 'Memorial Message (Late Muthusamy, Father)' },
  { kind: 'occasion', label: 'Other occasion wishes', example: 'Special Day Wishes' },
  { kind: 'monthly_event', label: 'Monthly event wishes', example: 'Monthly Event – Amavasai' },
  { kind: 'festival', label: 'Festival wishes', example: 'Festival Wishes – Thai Pongal' },
  { kind: 'reminder', label: 'Sponsorship reminders', example: 'Sponsorship Reminder – Birthday (5 Jan 2027)' },
  { kind: 'sponsorship_request', label: 'Sponsorship requests', example: 'Monthly Sponsorship Request – Jan 2027' },
  { kind: 'other', label: 'Any other message', example: 'Its name in the app' },
] as const;

export type AdminAlertKind = (typeof ADMIN_ALERT_TYPES)[number]['kind'];

/** What a sponsor message is about, for the alert's Type line. */
export interface AdminAlertInfo {
  kind: AdminAlertKind;
  /** Donation: category, amount, date. */
  category?: string | null;
  amount?: number | null;
  date?: string | null;
  /** Occasion / star day about a family member: their name and relation (left out for the sponsor's own). */
  person?: string | null;
  relation?: string | null;
  /** Monthly event, reminder or festival name. */
  event?: string | null;
  /** Other messages: the message's name in the app. */
  label?: string | null;
}

export const DEFAULT_ADMIN_ALERT_TEMPLATE = [
  '🔔 VP TRUST – Message Sent',
  '👤 Sponsor: {{sponsor_name}}',
  '📞 Number: {{sponsor_phone}}',
  '🎉 Type: {{message_type}}{{type_details}}',
  '📅 Date: {{sent_date}}',
  '💬 Message: {{message_body}}',
].join('\n');

export const ADMIN_ALERT_PLACEHOLDERS = ['sponsor_name', 'sponsor_phone', 'message_type', 'type_details', 'sent_date', 'message_body'] as const;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const clean = (v: unknown) => (v == null ? '' : String(v).trim()).replace(/^(undefined|null)$/i, '');

/** "30 Dec 2026" from YYYY-MM-DD (or an ISO time, read as its date); '' when not a date. */
export function alertDate(value: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || '');
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : '';
}

/** A moment as its IST date ("30 Dec 2026"). */
export function istDate(at: string | Date): string {
  const t = new Date(at).getTime();
  return Number.isNaN(t) ? '' : alertDate(new Date(t + 330 * 60_000).toISOString());
}

/** Indian grouping: ₹1,200 · ₹1,00,000 (no paise). '' for no amount. */
export function formatRupees(amount: number | null | undefined): string {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return '';
  const [whole] = String(Math.round(n)).split('.');
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `₹${rest ? `${rest},` : ''}${last3}`;
}

/** "+919876543210", "+971501234567"; the number as saved if it can't be read; '' when empty. */
export function alertPhone(phone: string | null | undefined): string {
  const raw = clean(phone);
  if (!raw) return '';
  return normalizePhone(raw)?.e164 ?? normalizePhone(`+${raw.replace(/\D/g, '')}`)?.e164 ?? raw;
}

const paren = (parts: (string | null | undefined)[]) => {
  const kept = parts.map(clean).filter(Boolean);
  return kept.length ? ` (${kept.join(' · ')})` : '';
};
const pair = (a?: string | null, b?: string | null) => {
  const kept = [a, b].map(clean).filter(Boolean);
  return kept.length ? ` (${kept.join(', ')})` : '';
};
const dash = (name: string, value?: string | null) => (clean(value) ? `${name} – ${clean(value)}` : name);

/** {{message_type}} and {{type_details}} for one message. */
export function alertTypeParts(info: AdminAlertInfo): { name: string; details: string } {
  switch (info.kind) {
    case 'donation_thanks':
      return { name: dash('Donation Thanks', info.category), details: paren([formatRupees(info.amount), alertDate(info.date), info.category]) };
    case 'birthday': return { name: 'Birthday Wishes', details: pair(info.person, info.relation) };
    case 'star_day': return { name: 'Star Day Wishes', details: pair(info.person, info.relation) };
    case 'anniversary': return { name: 'Anniversary Wishes', details: pair(info.person, info.relation) };
    case 'memorial': return { name: 'Memorial Message', details: pair(info.person, info.relation) };
    case 'occasion': return { name: `${clean(info.label) || 'Special Day'} Wishes`, details: pair(info.person, info.relation) };
    case 'monthly_event': return { name: dash('Monthly Event', info.event), details: '' };
    case 'festival': return { name: dash('Festival Wishes', info.event), details: '' };
    case 'reminder': return { name: dash('Sponsorship Reminder', info.event), details: paren([alertDate(info.date)]) };
    case 'sponsorship_request': return { name: clean(info.label) || 'Sponsorship Request', details: '' };
    default: return { name: clean(info.label) || 'Message', details: '' };
  }
}

/** The alert kind for a message logged without one, from its type. */
export function defaultAlertKind(messageType: MessageType): AdminAlertKind {
  switch (messageType) {
    case 'donation_thanks': return 'donation_thanks';
    case 'birthday_wish': return 'birthday';
    case 'anniversary_wish': return 'anniversary';
    case 'festival_wish': return 'festival';
    case 'sponsorship_request': return 'sponsorship_request';
    default: return 'other';
  }
}

export interface AlertValues {
  sponsor_name: string;
  sponsor_phone: string;
  message_type: string;
  type_details: string;
  sent_date: string;
  message_body: string;
}

/** The logged sponsor message → the alert's values. The body is the exact text the sponsor got. */
export function alertValuesFromLog(log: {
  sponsor_name: string | null; recipient_phone: string | null; sponsor_phone: string | null;
  alert_type_name?: string | null; alert_type_details?: string | null; type_label: string | null;
  sent_at: string; message_text: string;
}, fallbackType = 'Message'): AlertValues {
  return {
    sponsor_name: clean(log.sponsor_name),
    sponsor_phone: alertPhone(log.recipient_phone || log.sponsor_phone),
    message_type: clean(log.alert_type_name) || clean(log.type_label) || fallbackType,
    type_details: log.alert_type_name ? (log.alert_type_details || '') : '',
    sent_date: istDate(log.sent_at),
    message_body: log.message_text || '',
  };
}

/**
 * Fills the alert template. A line whose placeholders are all empty is left out
 * (with its label); an unknown or empty placeholder never shows as {{ }}, "undefined"
 * or "null". Values are put in once, so text inside the message is never re-read.
 */
export function fillAdminAlert(template: string, values: Partial<AlertValues>): string {
  const value = (key: string) => clean((values as Record<string, unknown>)[key]) && String((values as Record<string, unknown>)[key]);
  const lines = (template || DEFAULT_ADMIN_ALERT_TEMPLATE).replace(/\r\n/g, '\n').split('\n').filter((line) => {
    const keys = Array.from(line.matchAll(/\{\{\s*(\w+)\s*\}\}/g)).map((m) => m[1]);
    return keys.length === 0 || keys.some((k) => value(k));
  });
  return lines.join('\n').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => value(k) || '');
}

// ---------------------------------------------------------------- settings

export interface AdminRecipient { name: string; phone: string; active: boolean }

export interface AdminAlertSettings {
  recipients: AdminRecipient[];
  template: string;
  /** Kind → on; a kind that is not listed is on. */
  types: Partial<Record<AdminAlertKind, boolean>>;
}

/** From organization_settings; with no list yet (before migration 00043), the current admin number. */
export function adminAlertSettingsFrom(row: Record<string, unknown> | null | undefined, fallback: { name: string; phone: string }): AdminAlertSettings {
  const list = Array.isArray(row?.admin_alert_recipients) ? (row!.admin_alert_recipients as Partial<AdminRecipient>[]) : null;
  const recipients = list
    ? list.filter((r) => r && clean(r.phone)).map((r) => ({ name: clean(r.name) || 'Admin', phone: clean(r.phone), active: r.active !== false }))
    : [{ name: fallback.name, phone: fallback.phone, active: true }];
  const types = row?.admin_alert_types && typeof row.admin_alert_types === 'object' ? (row.admin_alert_types as AdminAlertSettings['types']) : {};
  return { recipients, template: clean(row?.admin_alert_template) ? String(row!.admin_alert_template) : DEFAULT_ADMIN_ALERT_TEMPLATE, types };
}

export const isAlertTypeOn = (s: AdminAlertSettings, kind: AdminAlertKind | string | null | undefined) =>
  s.types[(kind || 'other') as AdminAlertKind] !== false;

export const activeRecipients = (s: AdminAlertSettings) => s.recipients.filter((r) => r.active && normalizePhone(r.phone));

/** The sample used for the Settings preview and "Send test message" (the brief's example). */
export const SAMPLE_ALERT_VALUES: AlertValues = {
  sponsor_name: 'Test Sponsor',
  sponsor_phone: '+91XXXXXXXXXX',
  ...(() => { const t = alertTypeParts({ kind: 'donation_thanks', category: 'Food', amount: 1200, date: '2026-12-30' }); return { message_type: t.name, type_details: t.details }; })(),
  sent_date: '30 Dec 2026',
  message_body: '🙏 மக்கள் சேவையே மகேசன் சேவை\n\nமதிப்பிற்குரிய Test Sponsor அவர்களுக்கு வணக்கம்\n\n30 Dec 2026 அன்று நீங்கள் கருணையுடன் வழங்கிய ₹1,200 நன்கொடைக்கு வள்ளலார் பசியாற்றும் அறக்கட்டளை சார்பாக எங்களின் மனமார்ந்த நன்றிகள்',
};

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_ADMIN_ALERT_TEMPLATE, SAMPLE_ALERT_VALUES, activeRecipients, adminAlertSettingsFrom, alertPhone, alertTypeParts,
  alertValuesFromLog, defaultAlertKind, fillAdminAlert, formatRupees, isAlertTypeOn,
} from '@/lib/admin-alert';
import { occasionAlertInfo } from '@/lib/occasion-details';
import { buildWhatsAppLink as buildWhatsAppUrl } from '@/lib/phone';

const src = (p: string) => readFileSync(p, 'utf8');
const BODY = '🙏 மக்கள் சேவையே மகேசன் சேவை\n\nமதிப்பிற்குரிய Test Sponsor அவர்களுக்கு வணக்கம்\n\n30 Dec 2026 அன்று நீங்கள் கருணையுடன் வழங்கிய ₹1,200 நன்கொடைக்கு வள்ளலார் பசியாற்றும் அறக்கட்டளை சார்பாக எங்களின் மனமார்ந்த நன்றிகள்';

/** A logged sponsor message, as logMessage stores it. */
function sponsorLog(info: Parameters<typeof alertTypeParts>[0], extra: Record<string, unknown> = {}) {
  const t = alertTypeParts(info);
  return {
    sponsor_name: 'Test Sponsor', recipient_phone: '919876543210', sponsor_phone: '98765 43210', type_label: 'old label',
    alert_type_name: t.name, alert_type_details: t.details, sent_at: '2026-12-30T06:00:00Z', message_text: BODY, ...extra,
  };
}

// Test 1: the brief's example, line for line.
test('donation ₹1,200 for Food: the alert matches the example exactly', () => {
  const text = fillAdminAlert(DEFAULT_ADMIN_ALERT_TEMPLATE, alertValuesFromLog(sponsorLog({ kind: 'donation_thanks', category: 'Food', amount: 1200, date: '2026-12-30' })));
  assert.equal(text, [
    '🔔 VP TRUST – Message Sent',
    '👤 Sponsor: Test Sponsor',
    '📞 Number: +919876543210',
    '🎉 Type: Donation Thanks – Food (₹1,200 · 30 Dec 2026 · Food)',
    '📅 Date: 30 Dec 2026',
    `💬 Message: ${BODY}`,
  ].join('\n'));
  // The Settings preview / test message is the same example.
  assert.match(fillAdminAlert(DEFAULT_ADMIN_ALERT_TEMPLATE, SAMPLE_ALERT_VALUES), /🎉 Type: Donation Thanks – Food \(₹1,200 · 30 Dec 2026 · Food\)\n📅 Date: 30 Dec 2026\n💬 Message: 🙏/);
});

// Test 2: Type line for each message.
test('Type line: birthday (family / own), star day, memorial, monthly event, festival, reminder', () => {
  const line = (i: Parameters<typeof alertTypeParts>[0]) => { const t = alertTypeParts(i); return t.name + t.details; };
  assert.equal(line(occasionAlertInfo({ person_name: 'Priya', occasion_type: 'Birthday', relationship: 'Daughter' })), 'Birthday Wishes (Priya, Daughter)');
  assert.equal(line(occasionAlertInfo({ person_name: 'Ravi', occasion_type: 'Birthday', relationship: 'Self' })), 'Birthday Wishes');
  assert.equal(line(occasionAlertInfo({ person_name: 'Late Muthusamy', occasion_type: 'Death Anniversary', relationship: 'Father' })), 'Memorial Message (Late Muthusamy, Father)');
  assert.equal(line(occasionAlertInfo({ person_name: 'Ravi & Meena', occasion_type: 'Wedding Anniversary', relationship: 'Self' })), 'Anniversary Wishes');
  assert.equal(line({ kind: 'star_day', person: 'Priya', relation: 'Daughter' }), 'Star Day Wishes (Priya, Daughter)');
  assert.equal(line({ kind: 'star_day', person: null, relation: null }), 'Star Day Wishes');
  assert.equal(line({ kind: 'monthly_event', event: 'Amavasai' }), 'Monthly Event – Amavasai');
  assert.equal(line({ kind: 'festival', event: 'Pongal' }), 'Festival Wishes – Pongal');
  assert.equal(line({ kind: 'reminder', event: 'Birthday', date: '2027-01-05' }), 'Sponsorship Reminder – Birthday (5 Jan 2027)');
  assert.equal(line({ kind: 'other', label: 'Thank You Note' }), 'Thank You Note');
  assert.equal(defaultAlertKind('festival_wish'), 'festival');
});

// Test 3: Tamil, emoji and line breaks survive the WhatsApp link.
test('Tamil, emoji and line breaks are kept and survive URL encoding', () => {
  const text = fillAdminAlert(DEFAULT_ADMIN_ALERT_TEMPLATE, alertValuesFromLog(sponsorLog({ kind: 'festival', event: 'Thai Pongal' })));
  const url = buildWhatsAppUrl('919629522777', text)!;
  const sent = decodeURIComponent(new URL(url).searchParams.get('text') || '');
  assert.equal(sent, text);
  assert.ok(sent.includes(BODY), 'message body unchanged, line breaks kept');
  assert.ok(!/%0A/.test(sent) && url.includes('%0A'), 'line breaks encoded once');
});

// Test 7: no category → no empty brackets or extra symbols.
test('donation with no category, amount or date: nothing empty is shown', () => {
  assert.equal(alertTypeParts({ kind: 'donation_thanks', category: null, amount: 1200, date: '2026-12-30' }).name, 'Donation Thanks');
  assert.equal(alertTypeParts({ kind: 'donation_thanks', category: '', amount: 1200, date: '2026-12-30' }).details, ' (₹1,200 · 30 Dec 2026)');
  const bare = alertTypeParts({ kind: 'donation_thanks', category: undefined, amount: 0, date: null });
  assert.equal(bare.name + bare.details, 'Donation Thanks');
  const text = fillAdminAlert(DEFAULT_ADMIN_ALERT_TEMPLATE, { sponsor_name: 'A', sponsor_phone: '', message_type: 'Donation Thanks', type_details: '', sent_date: '30 Dec 2026', message_body: 'Hi' });
  assert.ok(!/\(\s*\)|· ·|undefined|null|\{\{/.test(text), text);
  assert.ok(!text.includes('📞'), 'empty number line removed with its label');
});

test('Indian amounts: ₹1,200 · ₹1,00,000 · ₹1,23,45,678', () => {
  assert.equal(formatRupees(1200), '₹1,200');
  assert.equal(formatRupees(100000), '₹1,00,000');
  assert.equal(formatRupees(12345678), '₹1,23,45,678');
  assert.equal(formatRupees(999), '₹999');
  assert.equal(formatRupees(0), '');
});

// Test 8: international numbers.
test('sponsor number with country code, Indian and international', () => {
  assert.equal(alertPhone('98765 43210'), '+919876543210');
  assert.equal(alertPhone('971501234567'), '+971501234567');
  assert.equal(alertPhone('+44 7700 900123'), '+447700900123');
  assert.equal(alertPhone(null), '');
});

test('unknown placeholders and empty values never show; text in the message is not re-read', () => {
  const text = fillAdminAlert('A {{nope}}\nB {{sponsor_name}}\n{{message_body}}', { sponsor_name: 'Ravi', message_body: 'Dear {{sponsor_name}} 🙏' });
  assert.equal(text, 'B Ravi\nDear {{sponsor_name}} 🙏');
  assert.equal(fillAdminAlert('X: {{sponsor_name}}', { sponsor_name: 'undefined' }), '');
});

test('settings: current admin is the default; types default on; inactive / invalid admins skipped', () => {
  const s = adminAlertSettingsFrom(null, { name: 'UDHAYA KUMAR', phone: '919629522777' });
  assert.deepEqual(s.recipients, [{ name: 'UDHAYA KUMAR', phone: '919629522777', active: true }]);
  assert.equal(s.template, DEFAULT_ADMIN_ALERT_TEMPLATE);
  assert.ok(isAlertTypeOn(s, 'festival'));
  const t = adminAlertSettingsFrom({ admin_alert_recipients: [{ name: 'A', phone: '+919629522777', active: true }, { name: 'B', phone: '123', active: true }, { name: 'C', phone: '+919876543210', active: false }], admin_alert_types: { festival: false } }, { name: 'x', phone: 'y' });
  assert.deepEqual(activeRecipients(t).map((r) => r.name), ['A']);
  assert.ok(!isAlertTypeOn(t, 'festival') && isAlertTypeOn(t, 'birthday'));
});

// Tests 4–6: sending rules (sources).
test('alert only after the sponsor message is sent; failure keeps it sent and can be resent; one alert only', () => {
  const client = src('lib/admin-alert-client.ts');
  const route = src('app/api/admin-alert/route.ts');
  const service = src('lib/message-service.ts');
  const migration = src('supabase/migrations/20261231120000_00043_admin_message_alerts.sql');
  // 4: never for a failed / unconfirmed message.
  assert.match(client, /log\.status !== 'sent' && log\.status !== 'delivered'\)\) return/);
  assert.match(route, /log\.status !== 'sent' && log\.status !== 'delivered'\) return NextResponse\.json\(\{ status: 'not_sent' \}\)/);
  assert.match(service, /if \(log\.status === 'sent'\) \{\s*await applySponsorEffects\(log\);\s*void startAdminAlert/);
  assert.match(service, /status: 'sent' \}\)\.eq\('id', id\)[\s\S]*startAdminAlert/);
  // 5: the alert's own status; the sponsor message's status is never touched.
  assert.ok(!/update\(\{[^}]*\bstatus: 'failed'/.test(client + route));
  assert.match(client, /Resend to admin|resendAdminAlert/);
  // 6: claim once, one sent alert per admin number, queue deduped.
  assert.match(route, /admin_alert_status\.in\.\(pending,failed,skipped\)/);
  assert.match(route, /already\.has\(wa\)/);
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS idx_message_logs_one_admin_alert/);
  assert.match(client, /inFlight\.has\(log\.id\)/);
  assert.match(client, /getAlertQueue\(\)\.some\(\(q\) => q\.logId === log\.id\)/);
});

test('one admin notification only: the old separate admin send is gone', () => {
  const dialog = src('components/shared/SendMessageDialog.tsx');
  assert.ok(!/buildAdminNotification|sendViaApi\(settings\.adminNumber|Send details to Admin/.test(dialog));
  assert.ok(!/buildAdminNotification/.test(src('lib/messaging.ts').replace(/\/\/.*$/gm, '')));
});

test('migration 00043 is additive and keeps the current admin as default', () => {
  const m = src('supabase/migrations/20261231120000_00043_admin_message_alerts.sql');
  assert.ok(!/\bDROP\s+(TABLE|COLUMN)|TRUNCATE|DELETE\s+FROM/i.test(m));
  assert.match(m, /WHERE admin_alert_recipients IS NULL/);
  assert.match(m, /Only an admin can change Admin Notifications/);
});

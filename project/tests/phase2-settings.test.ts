import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pickerCodes, pickerCodeOf, phoneFromParts } from '@/lib/phone';
import { groupDue, leadDaysFor, leadDaysFrom, type DueReminderRow } from '@/lib/reminders-due';
import { ackExtraRecipientsFrom } from '@/lib/acknowledgment';
import { applySpecialDayTypes, nextYearMissing, observanceKeyFromEnglish, observanceLabel, observanceMeta, specialDayKey, OBSERVANCE_KEYS, PAKSHA_EVENTS, INACTIVE_OBSERVANCE_KEYS } from '@/lib/observances';
import { globalSearch } from '@/lib/global-search';
import { activityLine, changeSummary, groupDeleted } from '@/lib/activity';
import { normalizeAppUser, ROLE_LABELS } from '@/lib/types';

test('country codes: Settings list cleaned, India first, unknown codes still valid with 7–15 digits', () => {
  assert.equal(pickerCodes(null)[0].code, '91');
  assert.ok(pickerCodes(null).some((c) => c.code === '971'));
  const saved = pickerCodes([{ code: '+49', name: 'Germany', flag: '🇩🇪' }, { code: '49', name: 'dup', flag: '' }, { code: 'abc', name: 'bad' }, { code: '971', name: 'UAE', flag: '🇦🇪' }]);
  assert.deepEqual(saved.map((c) => c.code), ['91', '49', '971']);
  assert.equal(pickerCodeOf('+4915123456789', saved), '49');
  assert.equal(pickerCodeOf('+919876543210', saved), '91');
  assert.equal(phoneFromParts('49', '15123456789')?.e164, '+4915123456789');
});

const row = (over: Partial<DueReminderRow>): DueReminderRow => ({
  id: 'r', owner_id: 'm1', monthly_sponsor_id: 'm1', sponsor_id: null, reason_key: 'fixed_day', reason_label: null, due_date: '2026-12-20', status: 'pending', ...over,
} as DueReminderRow);

test('lead days per type: own setting, else special-day setting, else a week; 0–30', () => {
  assert.deepEqual(leadDaysFrom({ birthday: '10', amavasai: 3, bad_key1: 4, fixed_day: 99, x: 'no' }), { birthday: 10, amavasai: 3, fixed_day: 30 });
  assert.deepEqual(leadDaysFrom([1, 2]), {});
  assert.equal(leadDaysFor(row({ reason_key: 'birthday', occasion_id: 'o' }), 2, { birthday: 10 }), 10);
  assert.equal(leadDaysFor(row({ reason_key: 'amavasai', observance_id: 'x' }), 2, {}), 2);
  assert.equal(leadDaysFor(row({}), 2, {}), 6);
  const contacts = [{ id: 'm1', kind: 'monthly' as const, name: 'A', phone: '9876543210', monthly_amount: 1, payment_day: 20, status: 'active' }];
  const birthday = row({ reason_key: 'birthday', occasion_id: 'o', due_date: '2026-12-20' });
  assert.equal(groupDue([birthday], contacts, '2026-12-11').week.length, 0, 'default: a week before');
  assert.equal(groupDue([birthday], contacts, '2026-12-11', 2, { birthday: 10 }).week.length, 1, '10 days before');
});

test('acknowledgment: extra recipients, valid numbers only, main number not repeated', () => {
  const org = { ack_whatsapp: '+919629522777', ack_extra_recipients: [{ name: 'Treasurer', whatsapp: '+919876543210' }, { name: 'Dup', whatsapp: '9629522777' }, { name: 'Bad', whatsapp: '123' }, { name: '', whatsapp: '+971501234567' }] };
  assert.deepEqual(ackExtraRecipientsFrom(org).map((r) => [r.name, r.whatsapp]), [['Treasurer', '919876543210'], ['+971501234567', '971501234567']]);
  assert.deepEqual(ackExtraRecipientsFrom({}), []);
});

test('special day types master: rename, new type in CSV import and labels, switch off', () => {
  applySpecialDayTypes([
    { key: 'amavasai', name_en: 'Amavasai (New Moon)', name_ta: 'அமாவாசை', icon: '🌑', twice_monthly: false, active: true, builtin: true, sort_order: 1 },
    { key: 'sashti', name_en: 'Sashti Viratham', name_ta: 'சஷ்டி', icon: '🦚', twice_monthly: true, active: false, builtin: true, sort_order: 6 },
    { key: 'thai_poosam', name_en: 'Thai Poosam', name_ta: 'தைப்பூசம்', icon: '✨', twice_monthly: false, active: true, sort_order: 100 },
  ]);
  assert.equal(specialDayKey(' Thai Poosam '), 'thai_poosam');
  assert.equal(observanceKeyFromEnglish('thai  poosam'), 'thai_poosam');
  assert.ok(OBSERVANCE_KEYS.includes('thai_poosam' as never));
  assert.ok(!PAKSHA_EVENTS.includes('thai_poosam' as never));
  assert.equal(observanceMeta('thai_poosam').ta, 'தைப்பூசம்');
  assert.equal(observanceLabel({ date: '2027-01-24', override_date: null, event_key: 'thai_poosam' as never }).en, 'Thai Poosam');
  assert.ok(INACTIVE_OBSERVANCE_KEYS.has('sashti'));
  assert.equal(observanceMeta('unknown_key').en, 'unknown_key', 'never crashes on an unknown key');
  applySpecialDayTypes([{ key: 'sashti', name_en: 'Sashti Viratham', name_ta: 'சஷ்டி விரதம்', icon: '🦚', twice_monthly: true, active: true, builtin: true }]);
  assert.ok(!INACTIVE_OBSERVANCE_KEYS.has('sashti'));
});

test('1 November warning when next year is not loaded', () => {
  assert.equal(nextYearMissing('2026-10-31', '2026-12-30'), null);
  assert.equal(nextYearMissing('2026-11-01', '2026-12-30'), 2027);
  assert.equal(nextYearMissing('2026-11-01', null), 2027);
  assert.equal(nextYearMissing('2026-12-11', '2036-12-31'), null);
});

test('global search: name, phone in any format, family member, receipt number', () => {
  const data = {
    sponsors: [{ id: 's1', full_name: 'Udhaya Kumar', phone: '+919876543210', city: 'Chennai', status: 'active' }],
    monthly: [{ id: 'm1', name: 'Lakshmi', phone: '+971501234567', status: 'active' }, { id: 'm2', name: 'Gone', phone: null, deleted_at: '2026-12-01' }],
    family: [{ id: 'f1', full_name: 'Magizh', relationship: 'Daughter', sponsor_id: 's1' }],
    donations: [{ id: 'd1', amount: 1500, donation_date: '2026-12-05', receipt_number: 'VP-0042', in_name_of: 'Magizh', sponsor_id: 's1' }],
  };
  assert.deepEqual(globalSearch('udhaya', data).map((h) => h.kind), ['sponsor', 'donation']);
  assert.deepEqual(globalSearch('98765 43210', data).map((h) => h.id), ['s1']);
  assert.deepEqual(globalSearch('0501234567', data).map((h) => h.id), ['m1']);
  const fam = globalSearch('magizh', data);
  assert.equal(fam[0].subtitle, 'Daughter of Udhaya Kumar');
  assert.deepEqual(fam.map((h) => h.kind), ['family', 'donation']);
  assert.equal(globalSearch('vp-0042', data)[0].title, '₹1,500 — Udhaya Kumar');
  assert.equal(globalSearch('gone', data).length, 0, 'deleted monthly sponsors are not found');
  assert.equal(globalSearch('u', data).length, 0, 'two letters at least');
});

test('activity log text and recycle bin batches', () => {
  assert.equal(activityLine({ user_name: 'Udhaya', action: 'added', entity_type: 'sponsors', summary: 'Ravi' }), 'Udhaya added Sponsor “Ravi”');
  assert.equal(changeSummary({ details: { changed: { phone: { from: '+9198', to: '+9197' }, status: { from: 'active', to: 'paused' } } } }), 'phone: +9198 → +9197; status: active → paused');
  const batches = groupDeleted([
    { id: 3, batch: 7, table_name: 'family_members', record_id: 'f', label: 'Magizh', deleted_at: '2026-12-11T10:00:00Z', deleted_by_name: 'A', restored_at: null },
    { id: 2, batch: 7, table_name: 'sponsors', record_id: 's', label: 'Udhaya Kumar', deleted_at: '2026-12-11T10:00:00Z', deleted_by_name: 'A', restored_at: null },
    { id: 4, batch: 7, table_name: 'donations', record_id: 'd', label: '₹500', deleted_at: '2026-12-11T10:00:00Z', deleted_by_name: 'A', restored_at: null },
    { id: 1, batch: 5, table_name: 'donations', record_id: 'x', label: '₹100', deleted_at: '2026-12-10T10:00:00Z', deleted_by_name: 'A', restored_at: '2026-12-10T11:00:00Z' },
  ]);
  assert.equal(batches[0].main.label, 'Udhaya Kumar');
  assert.deepEqual(batches[0].alsoRemoved, { 'Family member': 1, Donation: 1 });
  assert.equal(batches[1].restored, true);
});

test('roles: Admin and Staff', () => {
  assert.equal(ROLE_LABELS.collector, 'Staff');
  assert.equal(ROLE_LABELS.staff, 'Staff');
  assert.equal(normalizeAppUser({ role: 'staff' as const }).role, 'collector');
  assert.equal(normalizeAppUser({ role: 'admin' as const }).role, 'admin');
});

test('migration 00037: masters, activity log, recycle bin with restore, Staff role', () => {
  const sql = readFileSync('supabase/migrations/20261211120000_00037_settings_masters_activity_recycle_bin.sql', 'utf8');
  for (const re of [
    /ADD COLUMN IF NOT EXISTS country_codes jsonb/, /ADD COLUMN IF NOT EXISTS lead_days jsonb/, /ADD COLUMN IF NOT EXISTS ack_extra_recipients jsonb/,
    /CREATE TABLE IF NOT EXISTS special_day_types/, /REFERENCES special_day_types\(key\) ON UPDATE CASCADE/,
    /CREATE TRIGGER trg_log_activity AFTER INSERT OR UPDATE OR DELETE/, /DROP POLICY IF EXISTS "audit_logs_update" ON audit_logs/,
    /CREATE TABLE IF NOT EXISTS deleted_records/, /BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION keep_deleted_record/,
    /CREATE OR REPLACE FUNCTION restore_deleted\(p_batch bigint\)/, /is_generated = 'NEVER'/, /WHEN 'staff' THEN 'collector'/,
  ]) assert.match(sql, re);
  assert.doesNotMatch(sql, /reminder_time/);
});

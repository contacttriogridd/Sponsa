import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DONATION_REASONS, donorWithPurpose, inNameOfOptions, purposeValues, reasonForCategory, reasonLabel } from '@/lib/donation-purpose';
import { buildAckMessage } from '@/lib/acknowledgment';
import { buildThankYouMessage, THANK_YOU_PLACEHOLDERS } from '@/lib/thank-you';
import { DEFAULT_ORGANIZATION_NAMES as ORG } from '@/lib/organization';

test('reasons offered', () => {
  assert.deepEqual([...DONATION_REASONS], ['Birthday', 'Wedding Anniversary', 'Memorial / Death Anniversary', 'Amavasai', 'Pournami', 'Thanksgiving', 'General Donation', 'Other']);
  assert.equal(reasonForCategory('Memorial (Thithi)'), 'Memorial / Death Anniversary');
  assert.equal(reasonForCategory('Monthly'), '');
});

test('"<Sponsor> — for <In the name of> (<Reason>)"', () => {
  assert.equal(donorWithPurpose('Ravi', { in_name_of: 'Amma', reason: 'Memorial / Death Anniversary' }), 'Ravi — for Amma (Memorial / Death Anniversary)');
  assert.equal(donorWithPurpose('Ravi', { in_name_of: 'Amma' }), 'Ravi — for Amma');
  assert.equal(donorWithPurpose('Ravi', { reason: 'Pournami' }), 'Ravi (Pournami)');
  assert.equal(donorWithPurpose('Ravi', {}), 'Ravi');
  assert.equal(reasonLabel({ reason: 'Other', reason_detail: 'House warming' }), 'House warming');
  assert.equal(reasonLabel({ reason: 'Birthday', reason_detail: '60th' }), 'Birthday – 60th');
  assert.deepEqual(purposeValues({ in_name_of: ' Appa ', reason: 'Amavasai' }), { in_name_of: 'Appa', reason: 'Amavasai' });
});

test('quick picks: family and occasion names, no duplicates, not the sponsor', () => {
  assert.deepEqual(inNameOfOptions('Ravi', ['Amma', 'ravi', 'amma', null, 'Late Sri Raman', ' ']), ['Amma', 'Late Sri Raman']);
});

test('acknowledgment to Udhaya Sir carries in_name_of and reason', () => {
  const d = { amount: 2500, donation_date: '2026-12-08', payment_method: 'UPI', receipt_number: 'VPT-2026-00099', sponsor_category: 'Memorial (Thithi)', in_name_of: 'Amma', reason: 'Memorial / Death Anniversary' };
  assert.equal(buildAckMessage(d, 'Ravi', 'Priya'), 'Donation received: ₹2,500 from Ravi — for Amma (Memorial / Death Anniversary) on 8 Dec 2026 via UPI. Receipt No: VPT-2026-00099. Recorded by Priya.');
  // Old donations (no name, no reason) read exactly as before.
  assert.equal(buildAckMessage({ amount: 100, donation_date: '2026-11-21', sponsor_category: 'Birthday' }, 'Ravi', 'Priya').includes('from Ravi (Birthday) on'), true);
});

test('thank-you templates: {{in_name_of}} / {{reason}}, and {{organization_name}} still in both languages', () => {
  assert.ok(THANK_YOU_PLACEHOLDERS.includes('{{in_name_of}}' as never));
  const t = { en: 'For {{in_name_of}} ({{reason}}) — {{organization_name}}', ta: '{{in_name_of}} {{reason}} — {{organization_name}}' };
  const sponsor = { full_name: 'Ravi', preferred_name: null };
  const donation = { donation_date: '2026-12-08', type: 'Food', amount: 1000, in_name_of: 'Amma', reason: 'Birthday' };
  assert.equal(buildThankYouMessage(t, sponsor, donation, ORG, 'en'), `For Amma (Birthday) — ${ORG.org_name_en}`);
  assert.equal(buildThankYouMessage(t, sponsor, donation, ORG, 'ta'), `Amma பிறந்தநாள் — ${ORG.org_name_ta}`);
  assert.equal(buildThankYouMessage(t, sponsor, { donation_date: '2026-12-08', type: 'Food', amount: 1000 }, ORG, 'en'), `For Ravi (General Donation) — ${ORG.org_name_en}`);
});

test('migration 00033 is additive and backfills', () => {
  const sql = readFileSync('supabase/migrations/20261208130000_00033_donation_in_name_of_reason.sql', 'utf8');
  for (const c of ['in_name_of', 'reason', 'reason_detail']) assert.match(sql, new RegExp(`ADD COLUMN IF NOT EXISTS ${c} text`));
  assert.ok(!/DROP COLUMN/i.test(sql));
  assert.match(sql, /WHERE reason IS NULL/);
});

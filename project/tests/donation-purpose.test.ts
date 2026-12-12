import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DONATION_REASONS, donorWithPurpose, inNameOfOptions, purposeValues, reasonForCategory, reasonLabel } from '@/lib/donation-purpose';
import { buildAckMessage } from '@/lib/acknowledgment';
import { buildThankYouMessage, THANK_YOU_PLACEHOLDERS } from '@/lib/thank-you';
import { DEFAULT_ORGANIZATION_NAMES as ORG } from '@/lib/organization';

test('reasons offered', () => {
  assert.deepEqual([...DONATION_REASONS], ['Birthday', 'Wedding Anniversary', 'Memorial / Death Anniversary', 'Amavasai', 'Pournami', 'Monthly Sponsorship', 'Thanksgiving', 'General Donation', 'Other']);
  assert.equal(reasonForCategory('Memorial (Thithi)'), 'Memorial / Death Anniversary');
  assert.equal(reasonForCategory('Monthly'), 'Monthly Sponsorship');
});

test('"<Sponsor> — for <In the name of> (<Relation>) · <Reason>"', () => {
  assert.equal(donorWithPurpose('Udhaya Kumar', { in_name_of: 'Magizh', beneficiary_relation: 'Daughter', reason: 'Birthday' }), "Udhaya Kumar — for Magizh (Daughter) · Daughter's Birthday");
  assert.equal(donorWithPurpose('Ravi', { in_name_of: 'Amma', reason: 'Memorial / Death Anniversary' }), 'Ravi — for Amma · Death Anniversary / Memorial');
  assert.equal(donorWithPurpose('Ravi', { in_name_of: 'Amma' }), 'Ravi — for Amma');
  assert.equal(donorWithPurpose('Ravi', { reason: 'Pournami', beneficiary_relation: 'Self' }), 'Ravi · Pournami');
  assert.equal(donorWithPurpose('Ravi', {}), 'Ravi');
  assert.equal(reasonLabel({ reason: 'Other', reason_detail: 'House warming' }), 'House warming');
  assert.equal(reasonLabel({ reason: 'Birthday', reason_detail: '60th' }), 'Birthday – 60th');
  assert.deepEqual(purposeValues({ in_name_of: ' Appa ', reason: 'Amavasai' }), { in_name_of: 'Appa', member_name: 'Appa', relation: '', reason: 'Amavasai', reason_label: 'Amavasai', reason_label_ta: 'அமாவாசை' });
});

test('quick picks: family and occasion names, no duplicates, not the sponsor', () => {
  assert.deepEqual(inNameOfOptions('Ravi', ['Amma', 'ravi', 'amma', null, 'Late Sri Raman', ' ']), ['Amma', 'Late Sri Raman']);
});

test('acknowledgment to Udhaya Sir carries in_name_of and reason', () => {
  const d = { amount: 2500, donation_date: '2026-12-08', payment_method: 'UPI', receipt_number: 'VPT-2026-00099', sponsor_category: 'Memorial (Thithi)', in_name_of: 'Amma', reason: 'Memorial / Death Anniversary' };
  assert.equal(buildAckMessage(d, 'Ravi', 'Priya'), 'Donation received: ₹2,500 from Ravi — for Amma · Death Anniversary / Memorial on 8 Dec 2026 via UPI. Receipt No: VPT-2026-00099. Recorded by Priya.');
  const m = { amount: 1000, donation_date: '2026-12-10', payment_method: 'Cash', receipt_number: 'VPT-2026-00100', sponsor_category: 'Birthday', in_name_of: 'Magizh', beneficiary_relation: 'Daughter', reason: 'Birthday' };
  assert.equal(buildAckMessage(m, 'Udhaya Kumar', 'Priya'), "Donation received: ₹1,000 from Udhaya Kumar — for Magizh (Daughter) · Daughter's Birthday on 10 Dec 2026 via Cash. Receipt No: VPT-2026-00100. Recorded by Priya.");
  // Reason only (Self): "from Ravi · Amavasai".
  assert.ok(buildAckMessage({ amount: 500, donation_date: '2026-12-10', reason: 'Amavasai', beneficiary_relation: 'Self' }, 'Ravi', '').includes('from Ravi · Amavasai on'));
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

test('family relations map to each family table; nearby saved occasion suggested first', async () => {
  const { familyRelationFor, suggestOccasion, birthdayNear, reasonForOccasionType } = await import('@/lib/donation-purpose');
  assert.deepEqual(familyRelationFor('monthly', 'Wife'), { relationship: 'Spouse', relationship_other: null });
  assert.deepEqual(familyRelationFor('regular', 'Wife'), { relationship: 'Wife', relationship_other: null });
  assert.deepEqual(familyRelationFor('monthly', 'Grandchild'), { relationship: 'Grandchild', relationship_other: null });
  assert.deepEqual(familyRelationFor('monthly', 'Niece'), { relationship: 'Other', relationship_other: 'Niece' });
  assert.equal(reasonForOccasionType('Death Anniversary'), 'Memorial / Death Anniversary');
  assert.equal(birthdayNear('2015-03-14', '2026-12-10'), '2027-03-14');
  assert.equal(birthdayNear('2015-12-05', '2026-12-10'), '2026-12-05');
  const c = [
    { memberId: 'm1', name: 'Magizh', relation: 'Daughter', reason: 'Birthday' as const, date: '2026-12-14' },
    { memberId: null, name: 'Udhaya', relation: 'Self', reason: 'Wedding Anniversary' as const, date: '2026-12-11' },
    { memberId: 'm2', name: 'Amma', relation: 'Mother', reason: 'Memorial / Death Anniversary' as const, date: '2027-02-01' },
  ];
  assert.equal(suggestOccasion(c, '2026-12-10', 'any')!.name, 'Udhaya');
  assert.equal(suggestOccasion(c, '2026-12-10', 'm1')!.reason, 'Birthday');
  assert.equal(suggestOccasion(c, '2026-12-10', 'm2'), null, 'not within two weeks');
});

test('migration 00035: additive, received backfilled, Grandchild allowed', () => {
  const sql = readFileSync('supabase/migrations/20261210120000_00035_donation_beneficiary_received.sql', 'utf8');
  for (const c of ['beneficiary_member_id uuid', 'beneficiary_relation text', 'received boolean NOT NULL DEFAULT true', 'received_date date', 'reminder_id uuid']) assert.ok(sql.includes(`ADD COLUMN IF NOT EXISTS ${c}`), c);
  assert.ok(!/DROP COLUMN|DELETE FROM/i.test(sql));
  assert.match(sql, /'Grandchild'/);
});

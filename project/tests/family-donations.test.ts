import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_REASONS, DEFAULT_RELATIONS, applyDonationMasters, activeReasons, activeRelations, beneficiaryFields, categoryForReason,
  isForMember, joinNames, mostUsedReasons, nearestYearly, nextOccasionText, reasonForOccasion, reasonIdFor, smartReasonLabel, suggestReason,
  type MemberOccasion,
} from '@/lib/donation-masters';
import { donationSummary, donorWithPurpose, purposeValues } from '@/lib/donation-purpose';
import { buildAckMessage } from '@/lib/acknowledgment';
import { THANK_YOU_TEMPLATE_EN, THANK_YOU_TEMPLATE_TA, fillKnown, thankYouData, unfilledPlaceholders } from '@/lib/thank-you';
import { DEFAULT_ORGANIZATION_NAMES as ORG } from '@/lib/organization';
import { beneficiariesOf, byMember, byReasonMaster, byRelation, filterReport, type ReportDonation, type ReportMember } from '@/lib/reports';

const magizh = { id: 'm1', name: 'Magizh', relation: 'Daughter' };
const ravi = { id: 'm2', name: 'Ravi', relation: 'Son' };
const meena = { id: 'm3', name: 'Meena', relation: 'Daughter-in-law' };

test('masters: 23 listed relations (+ Spouse, Grandchild for old records) and 18 reasons', () => {
  assert.equal(DEFAULT_RELATIONS.length, 25);
  assert.equal(DEFAULT_REASONS.length, 18);
  assert.equal(DEFAULT_REASONS.find((r) => r.key === 'other')!.needs_note, true);
});

test('who it is for: self, one member, several, whole family, other name', () => {
  const self = beneficiaryFields('self', []);
  assert.deepEqual([self.beneficiary_type, self.in_name_of, self.beneficiary_relation, self.family_member_ids], ['self', null, 'Self', []]);

  const one = beneficiaryFields('family_member', [magizh]);
  assert.deepEqual([one.beneficiary_type, one.in_name_of, one.beneficiary_member_id, one.beneficiary_relation, one.family_member_ids], ['family_member', 'Magizh', 'm1', 'Daughter', ['m1']]);

  const two = beneficiaryFields('family_member', [ravi, meena]);
  assert.deepEqual([two.in_name_of, two.beneficiary_member_id, two.beneficiary_relation, two.family_member_ids], ['Ravi & Meena', null, null, ['m2', 'm3']]);
  assert.equal(joinNames(['Ravi', 'Meena', 'Kavin']), 'Ravi, Meena & Kavin');

  const all = beneficiaryFields('whole_family', [magizh]);
  assert.deepEqual([all.beneficiary_type, all.in_name_of, all.family_member_ids], ['whole_family', 'Whole family', []]);

  const other = beneficiaryFields('other_name', [], ' Late Sri Raman ', 'Grandfather');
  assert.deepEqual([other.beneficiary_type, other.in_name_of, other.other_beneficiary_name, other.beneficiary_relation], ['other_name', 'Late Sri Raman', 'Late Sri Raman', 'Grandfather']);
  // Other name left empty → Self.
  assert.equal(beneficiaryFields('other_name', [], '  ').beneficiary_type, 'self');
});

test('smart labels: "Daughter\'s Birthday (மகள் பிறந்தநாள்)", "Father\'s Death Anniversary (தந்தை நினைவு நாள்)"', () => {
  assert.deepEqual(smartReasonLabel('birthday', ['Daughter']), { en: "Daughter's Birthday", ta: 'மகள் பிறந்தநாள்' });
  assert.deepEqual(smartReasonLabel('death_anniversary', ['Father']), { en: "Father's Death Anniversary", ta: 'தந்தை நினைவு நாள்' });
  // Several people, self, or a reason that is not about one person: the plain reason.
  assert.equal(smartReasonLabel('wedding_anniversary', ['Son', 'Daughter-in-law']).en, 'Wedding Anniversary');
  assert.equal(smartReasonLabel('birthday', ['Self']).en, 'Birthday');
  assert.equal(smartReasonLabel('annadhanam', ['Daughter']).en, 'Annadhanam');
  assert.equal(smartReasonLabel('birthday', []).en, 'Birthday');
});

test('display: "Udhaya Kumar — for Magizh (Daughter) · Daughter\'s Birthday · 14 Mar · ₹1,000"', () => {
  const d = { ...beneficiaryFields('family_member', [magizh]), reason_id: 'birthday', occasion_date: '2027-03-14', amount: 1000 };
  assert.equal(donationSummary('Udhaya Kumar', d), "Udhaya Kumar — for Magizh (Daughter) · Daughter's Birthday · 14 Mar · ₹1,000");
  const two = { ...beneficiaryFields('family_member', [ravi, meena]), reason_id: 'wedding_anniversary' };
  assert.equal(donorWithPurpose('Udhaya Kumar', two), 'Udhaya Kumar — for Ravi & Meena · Wedding Anniversary');
  const self = { ...beneficiaryFields('self', []), reason_id: 'general_donation' };
  assert.equal(donorWithPurpose('Udhaya Kumar', self), 'Udhaya Kumar · General Donation');
});

test('template variables: family_head_name, member_name, relation, reason, reason_label (EN + TA)', () => {
  const d = { ...beneficiaryFields('family_member', [magizh]), reason_id: 'birthday', reason: 'Birthday', donation_date: '2026-12-12', type: 'Money', amount: 1000 };
  const v = purposeValues(d);
  assert.deepEqual([v.member_name, v.relation, v.reason, v.reason_label, v.reason_label_ta], ['Magizh', 'Daughter', 'Birthday', "Daughter's Birthday", 'மகள் பிறந்தநாள்']);
  const en = fillKnown(THANK_YOU_TEMPLATE_EN, thankYouData({ full_name: 'Udhaya Kumar', preferred_name: null }, d, ORG, 'en'));
  assert.ok(en.includes("towards Daughter's Birthday of Magizh"), en);
  assert.ok(en.includes("May Vallalar's blessings be with your family."));
  assert.deepEqual(unfilledPlaceholders(en), []);
  const ta = fillKnown(THANK_YOU_TEMPLATE_TA, thankYouData({ full_name: 'Udhaya Kumar', preferred_name: null }, d, ORG, 'ta'));
  assert.ok(ta.includes('Magizh அவர்களின் மகள் பிறந்தநாள் முன்னிட்டு'), ta);
  assert.ok(ta.includes(ORG.org_name_ta) && en.includes(ORG.org_name_en), '{{organization_name}} in both languages');
  assert.deepEqual(unfilledPlaceholders(ta), []);
  // The acknowledgment to Udhaya Sir uses the smart label.
  const ack = buildAckMessage({ ...d, payment_method: 'Cash', receipt_number: 'VPT-1' }, 'Udhaya Kumar', 'Priya');
  assert.ok(ack.includes("for Magizh (Daughter) · Daughter's Birthday on 12 Dec 2026"), ack);
});

test('suggestion: a saved occasion of the chosen person within ±15 days (configurable)', () => {
  const today = '2026-12-12';
  const occ: MemberOccasion[] = [
    { memberId: 'm1', name: 'Magizh', relation: 'Daughter', reasonKey: 'birthday', date: '2026-12-20', occasionId: 'o1' },
    { memberId: null, name: 'Udhaya', relation: 'Self', reasonKey: 'birthday', date: '2027-03-14' },
    { memberId: 'm2', name: 'Ravi', relation: 'Son', reasonKey: 'wedding_anniversary', date: '2026-12-02' },
  ];
  assert.equal(suggestReason(occ, today, ['m1'])!.occasionId, 'o1');
  assert.equal(suggestReason(occ, today, ['self']), null, 'head birthday is 3 months away');
  assert.equal(suggestReason(occ, today, ['m2'])!.reasonKey, 'wedding_anniversary', '10 days ago is still within 15');
  assert.equal(suggestReason(occ, today, ['m2'], 5), null, 'window set to 5 days');
  assert.equal(suggestReason(occ, today, ['m1', 'm2'])!.name, 'Magizh', 'nearest first (8 days ahead vs 10 days ago)');
  assert.equal(suggestReason(occ, today, []), null);
  assert.equal(nextOccasionText(occ[1], today), '🎂 Birthday · 14 Mar · in 92 days');
  assert.equal(nearestYearly('2015-03-14', today), '2027-03-14');
  assert.equal(nearestYearly('2015-12-05', today), '2026-12-05');
  assert.equal(reasonForOccasion('family_birthday'), 'birthday');
  assert.equal(reasonForOccasion('death_anniversary'), 'death_anniversary');
  assert.equal(reasonForOccasion('Wedding Anniversary'), 'wedding_anniversary');
});

test('old donations: reason key from the saved reason, else the category, else General Donation', () => {
  assert.equal(reasonIdFor({ reason: 'Memorial / Death Anniversary' }), 'death_anniversary');
  assert.equal(reasonIdFor({ reason: 'Amavasai' }), 'amavasai');
  assert.equal(reasonIdFor({ sponsor_category: 'Wedding Anniversary' }), 'wedding_anniversary');
  assert.equal(reasonIdFor({ monthly_sponsor_id: 'x' }), 'monthly_sponsorship');
  assert.equal(reasonIdFor({}), 'general_donation');
  assert.equal(reasonIdFor({ reason_id: 'annadhanam', reason: 'Birthday' }), 'annadhanam');
  assert.equal(categoryForReason('thithi'), 'Memorial (Thithi)');
  // An old donation (no reason_id, no family_member_ids) still shows as before.
  assert.equal(donorWithPurpose('Ravi', { in_name_of: 'Amma', reason: 'Pournami' }), 'Ravi — for Amma · Pournami');
  assert.ok(isForMember({ beneficiary_member_id: 'm1' }, 'm1'));
  assert.ok(isForMember({ family_member_ids: ['m2', 'm3'] }, 'm3'));
  assert.ok(!isForMember({ family_member_ids: ['m2'] }, 'm1'));
});

test('Settings: a switched-off relation / reason is hidden for new entries but old records keep their label', () => {
  applyDonationMasters(
    DEFAULT_RELATIONS.map((r) => (r.key === 'niece' ? { ...r, active: false } : r)),
    [...DEFAULT_REASONS.map((r) => (r.key === 'ear_piercing' ? { ...r, active: false } : r)), { key: 'retirement', name_en: 'Retirement', name_ta: 'பணி ஓய்வு', icon: '🎉', is_yearly: false, per_person: true, occasion_category: null, needs_note: false, active: true, sort_order: 19 }],
  );
  try {
    assert.ok(!activeRelations().some((r) => r.key === 'niece'));
    assert.ok(!activeReasons().some((r) => r.key === 'ear_piercing'));
    assert.equal(smartReasonLabel('ear_piercing', ['Daughter']).en, "Daughter's Ear Piercing", 'old record still labelled');
    assert.equal(smartReasonLabel('retirement', ['Father']).en, "Father's Retirement", 'a new reason from Settings works with no code change');
    const chips = mostUsedReasons([{ reason_id: 'retirement' }, { reason_id: 'retirement' }, { reason_id: 'birthday' }, { reason_id: 'ear_piercing' }], 3);
    assert.deepEqual(chips.map((r) => r.key), ['retirement', 'birthday', 'first_birthday']);
  } finally {
    applyDonationMasters(null, null);
  }
});

test('reports: by member (shared amount), by relation, by reason; filters', () => {
  const names = new Map([['h1', 'Udhaya Kumar'], ['h2', 'Ganeshan']]);
  const members = new Map<string, ReportMember>([
    ['m1', { name: 'Magizh', relation: 'Daughter', headId: 'h1' }],
    ['m2', { name: 'Ravi', relation: 'Son', headId: 'h1' }],
    ['m3', { name: 'Meena', relation: 'Daughter-in-law', headId: 'h1' }],
  ]);
  const list: ReportDonation[] = [
    { id: '1', donation_date: '2026-12-01', amount: 1000, sponsor_id: 'h1', family_member_ids: ['m1'], beneficiary_member_id: 'm1', reason_id: 'birthday' },
    { id: '2', donation_date: '2026-12-02', amount: 2000, sponsor_id: 'h1', family_member_ids: ['m2', 'm3'], reason_id: 'wedding_anniversary' },
    { id: '3', donation_date: '2026-12-03', amount: 500, sponsor_id: 'h1', beneficiary_relation: 'Self', reason: 'Amavasai' },
    { id: '4', donation_date: '2026-12-04', amount: 300, sponsor_id: 'h2', beneficiary_type: 'whole_family', in_name_of: 'Whole family', reason_id: 'annadhanam' },
  ];
  assert.deepEqual(beneficiariesOf(list[2], names, members), [{ key: 'self:h1', name: 'Udhaya Kumar', relation: 'Self', head: 'Udhaya Kumar' }]);
  const m = byMember(list, names, members);
  assert.deepEqual(m.rows.find((r) => r[0] === 'Ravi'), ['Ravi', 'Son', 'Udhaya Kumar', 1, 1000]);
  assert.deepEqual(m.rows.find((r) => r[0] === 'Whole family'), ['Whole family', 'Whole family', 'Ganeshan', 1, 300]);
  assert.equal(m.rows.reduce((s, r) => s + Number(r[4]), 0), 3800, 'shares add up to the total');
  const rel = byRelation(list, names, members);
  assert.deepEqual(rel.rows.find((r) => r[0] === 'Daughter'), ['Daughter', 1, 1000]);
  const rea = byReasonMaster(list);
  assert.deepEqual(rea.rows.find((r) => String(r[0]).includes('Amavasai')), ['🌑 Amavasai', 1, 500]);
  assert.deepEqual(filterReport(list, { relation: 'Son' }, names, members).map((d) => d.id), ['2']);
  assert.deepEqual(filterReport(list, { member: 'm1' }, names, members).map((d) => d.id), ['1']);
  assert.deepEqual(filterReport(list, { head: 'h2' }, names, members).map((d) => d.id), ['4']);
  assert.deepEqual(filterReport(list, { reason: 'amavasai' }, names, members).map((d) => d.id), ['3']);
});

test('migration 00038 is additive and leaves old donations unchanged', () => {
  const sql = readFileSync('supabase/migrations/20261212120000_00038_family_donations_masters.sql', 'utf8');
  assert.ok(!/DROP\s+TABLE/i.test(sql), 'no table dropped');
  assert.ok(!/DROP\s+COLUMN/i.test(sql), 'no column dropped');
  assert.ok(!/DELETE\s+FROM\s+donations/i.test(sql), 'no donation deleted');
  for (const c of ['beneficiary_type', 'family_member_ids', 'other_beneficiary_name', 'reason_id']) assert.match(sql, new RegExp(`ADD COLUMN IF NOT EXISTS ${c}`));
  assert.match(sql, /CREATE TABLE IF NOT EXISTS relations/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS donation_reasons/);
  assert.match(sql, /donations_unchanged/, 'before / after fingerprint check');
  // Every built-in reason and relation is seeded.
  for (const r of DEFAULT_REASONS) assert.ok(sql.includes(`'${r.key}'`), `reason ${r.key} seeded`);
  for (const r of DEFAULT_RELATIONS) assert.ok(sql.includes(`'${r.key}'`), `relation ${r.key} seeded`);
});

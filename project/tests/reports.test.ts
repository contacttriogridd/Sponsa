import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byMonth, byReason, bySponsor, monthsBetween, receivedBetween, tableCsvRows, unpaidMonthly, type ReportDonation } from '@/lib/reports';

const d = (id: string, date: string, amount: number, over: Partial<ReportDonation> = {}): ReportDonation => ({ id, donation_date: date, amount, ...over });
const ALL = [
  d('1', '2026-11-05', 1000, { monthly_sponsor_id: 'm1', reason: 'Monthly Sponsorship' }),
  d('2', '2026-12-05', 1000, { monthly_sponsor_id: 'm1', reason: 'Monthly Sponsorship' }),
  d('3', '2026-12-08', 2500, { sponsor_id: 's1', reason: 'Birthday' }),
  d('4', '2026-12-19', 500, { sponsor_id: 's1', reason: 'Amavasai' }),
  d('5', '2026-12-20', 700, { sponsor_id: 's2', reason: 'Birthday', received: false }),
  d('6', '2026-12-21', 300, { sponsor_name: 'Walk-in donor', type: 'Food' }),
];

test('only received donations in the period count', () => {
  assert.deepEqual(receivedBetween(ALL, '2026-12-01', '2026-12-31').map((x) => x.id), ['2', '3', '4', '6']);
  assert.deepEqual(monthsBetween('2026-11', '2027-02'), ['2026-11', '2026-12', '2027-01', '2027-02']);
});

test('by month: every month in the range, with totals', () => {
  const t = byMonth(receivedBetween(ALL, '2026-11-01', '2027-01-31'), '2026-11', '2027-01');
  assert.deepEqual(t.rows, [['Nov 2026', 1, 1000], ['Dec 2026', 4, 4300], ['Jan 2027', 0, 0]]);
  assert.deepEqual(t.total, ['Total', 5, 5300]);
});

test('by type and by sponsor', () => {
  const list = receivedBetween(ALL, '2026-12-01', '2026-12-31');
  assert.deepEqual(byReason(list).rows, [['Birthday', 1, 2500], ['Monthly Sponsorship', 1, 1000], ['Amavasai', 1, 500], ['Annadhanam', 1, 300]]);
  const s = bySponsor(list, new Map([['s1', 'Udhaya Kumar'], ['m1', 'Lakshmi']]));
  assert.deepEqual(s.rows, [['Udhaya Kumar', 2, 3000, '2026-12-19'], ['Lakshmi', 1, 1000, '2026-12-05'], ['Walk-in donor', 1, 300, '2026-12-21']]);
  assert.deepEqual(tableCsvRows(s)[0], ['Sponsor', 'Donations', 'Amount', 'Last donation']);
});

test('unpaid monthly sponsors for a month', () => {
  const sponsors = [
    { id: 'm1', name: 'Lakshmi', phone: '+919876543210', monthly_amount: 1000, payment_day: 5, start_date: '2025-01-01', status: 'active' },
    { id: 'm2', name: 'Bala', phone: null, monthly_amount: 500, payment_day: 10, start_date: '2025-01-01', status: 'active' },
    { id: 'm3', name: 'Chitra', phone: null, monthly_amount: 800, payment_day: 1, start_date: '2027-01-01', status: 'active' },
    { id: 'm4', name: 'Devi', phone: null, monthly_amount: 800, payment_day: 1, start_date: null, status: 'paused' },
    { id: 'm5', name: 'Ezhil', phone: null, monthly_amount: 800, payment_day: 1, start_date: null, status: 'active', deleted_at: '2026-12-01' },
    { id: 'm6', name: 'Fathima', phone: null, monthly_amount: 600, payment_day: 2, start_date: null, status: 'active' },
  ];
  const donations = [...ALL, d('7', '2026-12-02', 600, { monthly_sponsor_id: 'm6', received: false })];
  const t = unpaidMonthly(sponsors, donations, '2026-12');
  assert.deepEqual(t.sponsors.map((s) => s.name), ['Fathima', 'Bala'], 'not-received money does not count as paid');
  assert.deepEqual(t.rows[1], ['Bala', '', 10, 500, 'Never']);
  assert.equal(unpaidMonthly(sponsors, donations, '2027-01').sponsors.some((s) => s.name === 'Lakshmi'), true);
  assert.deepEqual(unpaidMonthly(sponsors, donations, '2027-01').rows.find((r) => r[0] === 'Lakshmi')?.[4], '2026-12-05');
});

test('template editor: variable inserted at the cursor, preview fills samples', async () => {
  const { insertAt, renderTemplate, SAMPLE_TEMPLATE_VALUES } = await import('@/lib/templates');
  assert.deepEqual(insertAt('Hello !', 6, 6, '{{sponsor_name}}'), { value: 'Hello {{sponsor_name}}!', cursor: 22 });
  assert.deepEqual(insertAt('Hi NAME', 3, 7, '{{in_name_of}}'), { value: 'Hi {{in_name_of}}', cursor: 17 });
  const out = renderTemplate('For {{in_name_of}} ({{relation}}) · {{reason}}', SAMPLE_TEMPLATE_VALUES, { org_name_en: 'VP TRUST', org_name_ta: 'வள்ளலார்' } as never);
  assert.equal(out, 'For Magizh (Daughter) · Birthday');
});

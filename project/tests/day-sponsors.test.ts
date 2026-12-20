import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayStatus, occasionReasonKey, sponsorsForDay, statusCounts, visibleNames } from '@/lib/day-sponsors';
import { lunarDaysWithSponsors } from '@/lib/monthly-reminders';
import { observanceViews, type Observance } from '@/lib/observances';

const sp = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id, name, status: 'active', start_date: '2025-01-01', monthly_amount: 1000, deleted_at: null as string | null, ...over,
});
const obs = (id: string, date: string, key: Observance['event_key']): Observance =>
  ({ id, date, event_key: key, event_en: key, event_ta: key, is_hidden: false, override_date: null, note: null, source: 'csv', created_at: '', updated_at: '' } as Observance);

// The reported bug: Amavasai 7 Jan showed no sponsors; Pournami 23 Dec showed only "2 sponsors" with no names.
test('lunar matching (20 Dec 2026, C16): only opted-in sponsors on Amavasai 7 Jan and Pournami 23 Dec, by name', () => {
  const sponsors = [
    sp('a', 'Arun'), sp('b', 'Bala', { reminder_recurrence: 'pournami' }),
    sp('c', 'Chitra', { sponsor_events: [{ event_key: 'amavasai', amount: null, paksha: 'both' }] }),
    sp('d', 'Devi', { status: 'paused' }), sp('e', 'Ezhil', { deleted_at: '2026-11-01' }),
    sp('f', 'Fathima', { start_date: '2027-02-01' }), sp('g', 'Gopal', { family_of: 'a' }),
  ];
  const events = observanceViews([obs('p', '2026-12-23', 'pournami'), obs('n', '2027-01-07', 'amavasai')], '2026-12-10', '2027-01-31');
  const [pournami, amavasai] = events;
  // Standing opt-in from the form: Monthly reminder (Bala → Pournami) or the Monthly Events ticks (Chitra → Amavasai).
  assert.deepEqual(sponsorsForDay(pournami, sponsors).map((s) => s.name), ['Bala']);
  assert.deepEqual(sponsorsForDay(amavasai, sponsors).map((s) => s.name), ['Chitra']);
  // One-month changes from the card: Arun in for January's Amavasai; Bala out of December's Pournami.
  const plans = [
    { monthly_sponsor_id: 'a', plan_type: 'amavasai', start_date: '2027-01-01', end_date: '2027-01-31', active: true, source: 'app' },
    { monthly_sponsor_id: 'b', plan_type: 'pournami', start_date: '2026-12-01', end_date: '2026-12-31', active: false, source: 'app' },
  ];
  assert.deepEqual(sponsorsForDay(pournami, sponsors, plans).map((s) => s.name), []);
  assert.deepEqual(sponsorsForDay(amavasai, sponsors, plans).map((s) => s.name), ['Arun', 'Chitra']);
  // Dates beyond the "days before" window carry names too (they used to show a count only); count = names.
  const days = lunarDaysWithSponsors(sponsors, events, '2026-12-10', 2, plans);
  assert.deepEqual(days.map((d) => [d.inWindow, d.sponsors.map((s) => s.name)]), [[false, []], [false, ['Arun', 'Chitra']]]);
});

test('other special days list only sponsors whose plan includes them', () => {
  const sponsors = [sp('a', 'Arun'), sp('b', 'Bala', { reminder_recurrence: 'pradosham' }), sp('c', 'Chitra', { sponsor_events: [{ event_key: 'ekadashi', amount: 300, paksha: 'both' }] })];
  const [pradosham, ekadashi] = observanceViews([obs('x', '2026-12-17', 'pradosham'), obs('y', '2026-12-20', 'ekadashi')], '2026-12-10', '2026-12-31');
  assert.deepEqual(sponsorsForDay(pradosham, sponsors).map((s) => s.name), ['Bala']);
  assert.deepEqual(sponsorsForDay(ekadashi, sponsors).map((s) => s.name), ['Chitra']);
});

test('status per name: Pending, Sent, Received (reminder or a received donation for the date)', () => {
  const reminders = [
    { owner_id: 'a', reason_key: 'amavasai', due_date: '2027-01-07', status: 'sent' },
    { owner_id: 'b', reason_key: 'amavasai', due_date: '2027-01-07', status: 'donated' },
  ];
  const donations = [
    { monthly_sponsor_id: 'c', donation_date: '2027-01-07', received: true },
    { monthly_sponsor_id: 'd', donation_date: '2027-01-07', received: false },
  ];
  assert.equal(dayStatus('a', '2027-01-07', 'amavasai', reminders, donations), 'sent');
  assert.equal(dayStatus('b', '2027-01-07', 'amavasai', reminders, donations), 'received');
  assert.equal(dayStatus('c', '2027-01-07', 'amavasai', reminders, donations), 'received');
  assert.equal(dayStatus('d', '2027-01-07', 'amavasai', reminders, donations), 'pending', 'not yet received');
  assert.equal(dayStatus('a', '2027-01-07', 'pournami', reminders, donations), 'pending', 'other reason');
  assert.equal(dayStatus('a', '2027-01-07', '', reminders, donations), 'sent', 'any reason');
  assert.deepEqual(statusCounts(['pending', 'sent', 'received', 'pending']), { pending: 2, sent: 1, received: 1, total: 4 });
});

test('up to 5 names, then "+N more" which expands', () => {
  const list = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  assert.deepEqual(visibleNames(list, false), { shown: ['A', 'B', 'C', 'D', 'E'], more: 2 });
  assert.deepEqual(visibleNames(list, true), { shown: list, more: 0 });
  assert.deepEqual(visibleNames(['A', 'B'], false), { shown: ['A', 'B'], more: 0 });
});

test('occasion reason key matches the database generator', () => {
  assert.equal(occasionReasonKey({ occasion_type_key: 'birthday', occasion_type: 'Birthday' }), 'birthday');
  assert.equal(occasionReasonKey({ occasion_type_key: null, occasion_type: 'Wedding Anniversary' }), 'wedding_anniversary');
  assert.equal(occasionReasonKey({ occasion_type: 'Memorial / Ninaivu Naal' }), 'memorial_ninaivu_naal');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  bulkSummary, missingForMove, moveDetailsPayload, moveLabel, otherKind, parseMoveAmount, planToMonthly, planToSponsors, samePhone, actionError,
} from '@/lib/sponsor-move';
import { historyLine } from '@/lib/activity';
import { sponsorTotal, unlinkedMonthly } from '@/lib/sponsor-totals';

// Sponsor actions (26 Dec 2026): edit, move between lists, change category, soft delete, history.

const sponsorRow = (over: Record<string, unknown> = {}) => ({
  full_name: 'Lakshmi', phone: null, whatsapp: '+919876543210', dob: '1980-05-04', address: '12 Car Street', notes: 'Temple trustee',
  email: 'l@example.com', sponsor_category: 'Birthday', sponsorship_amount: 1500, payment_mode: 'UPI', ...over,
});
const monthlyRow = (over: Record<string, unknown> = {}) => ({
  name: 'Ravi', phone: '9876500000', dob: '1975-01-20', address: null, notes: null, monthly_amount: 500,
  star: 3, raasi: 1, payment_day: 5, reminder_recurrence: 'amavasai', sponsor_events: [], start_date: '2026-01-01', status: 'active', ...over,
});

test('move to Monthly: matching details carried, the rest kept and listed (events with no Monthly field are kept)', () => {
  const plan = planToMonthly(sponsorRow(), [{ name: 'Meena' }], [
    { occasion_type_key: 'self_birthday', occasion_type: 'Birthday', person_name: 'Lakshmi', occasion_date: '1980-05-04', active: true },
    { occasion_type_key: 'wedding_anniversary', occasion_type: 'Wedding Anniversary', person_name: 'Lakshmi & Kumar', occasion_date: '2005-02-10', active: true },
  ], { donations: 4, messages: 2 });
  for (const c of ['Name', 'Mobile', 'Date of birth', 'Address', 'Notes', 'Amount', 'Payment mode', 'Family members (1)']) assert.ok(plan.carried.includes(c), c);
  assert.ok(plan.carried.some((c) => c.startsWith('Donation history (4)')));
  assert.ok(plan.kept.includes('Email'));
  assert.ok(plan.kept.includes('Category (Birthday)'));
  assert.ok(plan.kept.some((k) => k.startsWith('Wedding Anniversary — Lakshmi & Kumar')), 'anniversary is paused, not lost');
  assert.ok(!plan.kept.some((k) => k.startsWith('Birthday')), 'own birthday moves as the date of birth');
});

test('move to Sponsors: star, raasi, payment day and lunar reminder are kept for a move back', () => {
  const plan = planToSponsors(monthlyRow(), [{ name: 'Son', star: 4 }], { donations: 1, messages: 0 });
  assert.deepEqual(plan.carried.slice(0, 3), ['Name', 'Mobile', 'Date of birth (Birthday event)']);
  assert.ok(plan.kept.includes('Natchathiram / Raasi'));
  assert.ok(plan.kept.includes('Payment day (5)'));
  assert.ok(plan.kept.includes('Monthly reminder (amavasai)'));
  assert.ok(plan.kept.includes("Family members' Natchathiram / Raasi (1)"));
});

test('required details: Sponsors need mobile and category; Monthly needs nothing more; amount stays optional', () => {
  assert.deepEqual(missingForMove('sponsor', null, {}), []);
  assert.equal(missingForMove('monthly', null, {}).length, 2);
  assert.deepEqual(missingForMove('monthly', '9876500000', { sponsor_category: 'Birthday' }), []);
  // The person's earlier Sponsors record supplies both.
  assert.deepEqual(missingForMove('monthly', null, {}, { phone: '+919876500000', category: 'Wedding Anniversary' }), []);
  // "Monthly" is not a Sponsors category.
  assert.equal(missingForMove('monthly', '98765', {}, { category: 'Monthly' }).length, 1);
  assert.deepEqual(parseMoveAmount(''), { value: null });
  assert.equal(parseMoveAmount('750').value, 750);
  assert.ok(parseMoveAmount('-5').error);
});

test('move payload sends only the new list fields, plus what was kept', () => {
  const plan = { carried: ['Name'], kept: ['Email'] };
  const toMonthly = moveDetailsPayload('sponsor', { amount: '', star: 2, payment_day: '10', whatsapp: 'x', sponsor_category: 'Birthday' }, plan);
  assert.deepEqual(toMonthly, { kept: ['Email'], carried: ['Name'], amount: null, star: 2, payment_day: 10 });
  const toSponsors = moveDetailsPayload('monthly', { amount: '300', whatsapp: '9876500000', sponsor_category: 'Other', star: 1 }, plan);
  assert.deepEqual(toSponsors, { kept: ['Email'], carried: ['Name'], amount: 300, whatsapp: '9876500000', sponsor_category: 'Other' });
});

test('same phone in the other list is a warning (any format), excluding the same person', () => {
  const others = [{ id: 'm1', name: 'Ravi', phones: ['98765 00000'] }, { id: 'm2', name: 'Self link', phones: ['+91 98765 00000'] }, { id: 'm3', name: 'Other', phones: ['9000000000'] }];
  assert.deepEqual(samePhone(['+919876500000'], others, ['m2']).map((o) => o.id), ['m1']);
  assert.deepEqual(samePhone([null, ''], others), []);
});

test('labels and results: bilingual menu labels, bulk summary counts', () => {
  assert.equal(otherKind('sponsor'), 'monthly');
  assert.match(moveLabel('sponsor'), /Move to Monthly Sponsors · மாத நன்கொடையாளராக மாற்று/);
  assert.match(moveLabel('monthly'), /Move to Sponsors · பொது நன்கொடையாளராக மாற்று/);
  assert.equal(bulkSummary([{ id: 'a', name: 'A', ok: true }, { id: 'b', name: 'B', ok: true }, { id: 'c', name: 'C', ok: false }], 'moved'), '2 moved · 1 needs details or failed');
  assert.match(actionError({ code: 'PGRST202', message: 'x' }), /migration 00040/);
});

test('counts after a move: a monthly record linked to a hidden sponsor counts once, never twice or zero', () => {
  const monthly = [{ id: 'm1', status: 'active', sponsor_id: 's1' }, { id: 'm2', status: 'active', sponsor_id: 's2' }, { id: 'm3', status: 'active', sponsor_id: null, deleted_at: '2026-12-26' }];
  // s1 moved to Monthly (hidden from Sponsors); s2 is still listed.
  const listed = new Set(['s2']);
  assert.deepEqual(unlinkedMonthly(monthly, 'active', listed).map((m) => m.id), ['m1']);
  assert.equal(sponsorTotal([{ id: 's2', status: 'active' }], monthly, 'active', listed), 2);
  // Without the set (older callers) links count as the same person.
  assert.equal(unlinkedMonthly(monthly, 'active').length, 0);
});

test('history lines: moves, deletes and restores in words', () => {
  assert.equal(historyLine({ user_name: 'Priya', action: 'moved', entity_type: 'sponsors', summary: 'Lakshmi', details: { from: 'sponsors', to: 'monthly_sponsors' } }),
    'Priya moved “Lakshmi” from Sponsors to Monthly Sponsors');
  assert.equal(historyLine({ user_name: null, action: 'moved back', entity_type: 'sponsors', summary: 'Lakshmi', details: { from: 'monthly_sponsors' } }),
    'System moved “Lakshmi” back here from Monthly Sponsors');
  assert.match(historyLine({ user_name: 'Admin', action: 'deleted', entity_type: 'sponsors', summary: 'Lakshmi', details: { donations_kept: 3 } }), /3 donations kept/);
});

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('migration 00040 is additive and has the move / delete / restore functions with role checks', () => {
  const sql = read('supabase/migrations/20261226120000_00040_sponsor_actions_move_soft_delete.sql');
  for (const fn of ['move_sponsor', 'delete_sponsor', 'restore_sponsor', 'refresh_due_reminders', 'hide_sponsor_parts', 'show_sponsor_parts']) {
    assert.match(sql, new RegExp(`FUNCTION (public\\.)?${fn}\\(`, "i"), fn);
  }
  assert.match(sql, /current_app_role\(\)/);
  assert.doesNotMatch(sql, /\bDROP\s+TABLE\b|\bTRUNCATE\b|\bDROP\s+COLUMN\b/i);
  assert.doesNotMatch(sql, /UPDATE\s+public\.donations/i, 'past donations are never changed');
});

test('lists, dropdowns, counts and reminders skip deleted sponsors', () => {
  for (const p of ['app/sponsors/page.tsx', 'app/dashboard/page.tsx', 'app/reminders/page.tsx', 'app/calendar/page.tsx', 'lib/reminder-engine.ts', 'components/shared/RecordDonationDialog.tsx']) {
    assert.match(read(p), /\.is\(\s*'deleted_at',\s*null\)/, p);
  }
  assert.match(read('app/settings/recycle-bin/page.tsx'), /\.is\('moved_at', null\)/);
});

test('monthly_sponsors → sponsors embeds name the sponsor_id link (00040 added two more links, a bare embed is ambiguous)', () => {
  for (const p of ['app/monthly-sponsors/page.tsx', 'components/monthly/MonthlySponsorDetailDrawer.tsx', 'lib/monthly-requests-store.ts', 'lib/reminders-due-store.ts']) {
    const src = read(p);
    assert.doesNotMatch(src, /from\('monthly_sponsors'\)\.select\('[^']*[^_!]sponsors\(/, p);
    assert.match(src, /sponsors!monthly_sponsors_sponsor_id_fkey\(/, p);
  }
});

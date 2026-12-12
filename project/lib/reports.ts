/**
 * Reports (Part C): donations by month, by reason (occasion / special day
 * type) and by sponsor, and monthly sponsors who have not paid for a month.
 * Only received donations count. Pure, so it can be tested; the page and
 * the Excel / CSV export use the same tables.
 */
import { categoryOf, type DonationCategory } from '@/lib/donations';
import { reasonLabel } from '@/lib/donation-purpose';
import { reasonIdFor, reasonMeta, relationMeta } from '@/lib/donation-masters';
import type { Cell } from '@/lib/export';

export interface ReportDonation {
  id: string;
  amount: number | string;
  donation_date: string;
  received?: boolean | null;
  sponsor_id?: string | null;
  monthly_sponsor_id?: string | null;
  sponsor_name?: string | null;
  sponsor_category?: string | null;
  sponsor_type?: string | null;
  type?: string | null;
  reason?: string | null;
  reason_detail?: string | null;
  deleted_at?: string | null;
  /** Migration 00038: who it is for and the reason key. */
  reason_id?: string | null;
  beneficiary_type?: string | null;
  family_member_ids?: string[] | null;
  beneficiary_member_id?: string | null;
  beneficiary_relation?: string | null;
  in_name_of?: string | null;
}

/** A family member, for the reports: name, relation and whose family. */
export interface ReportMember { name: string; relation: string; headId: string }

export interface ReportTable {
  name: string;
  columns: string[];
  rows: Cell[][];
  /** Column indexes holding rupees (₹ format in Excel). */
  money: number[];
  total?: Cell[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthTitle = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const amt = (d: ReportDonation) => Number(d.amount) || 0;

/** Received donations between two dates (inclusive). */
export function receivedBetween<D extends ReportDonation>(list: D[], from: string, to: string): D[] {
  return list.filter((d) => d.received !== false && !d.deleted_at && d.donation_date >= from && d.donation_date <= to);
}

/** Every month from → to, even with no donations. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

export function byMonth(list: ReportDonation[], from: string, to: string): ReportTable {
  const months = monthsBetween(from, to);
  const sums = new Map(months.map((m) => [m, { count: 0, amount: 0 }]));
  for (const d of list) {
    const s = sums.get(d.donation_date.slice(0, 7));
    if (s) { s.count++; s.amount += amt(d); }
  }
  const rows = months.map((m) => [monthTitle(m), sums.get(m)!.count, sums.get(m)!.amount]);
  return { name: 'By month', columns: ['Month', 'Donations', 'Amount'], rows, money: [2], total: ['Total', list.length, list.reduce((a, d) => a + amt(d), 0)] };
}

/** The reason as recorded (Birthday, Amavasai, Monthly Sponsorship, …), else the donation category. */
export function reasonOf(d: ReportDonation): string {
  return reasonLabel({ reason: d.reason, reason_detail: d.reason_detail, reason_id: d.reason_id }) || (categoryOf(d as never) as DonationCategory | string);
}

const headIdOf = (d: ReportDonation) => d.monthly_sponsor_id || d.sponsor_id || '';
const headNameOf = (d: ReportDonation, names: Map<string, string>) => names.get(headIdOf(d)) || d.sponsor_name || 'Walk-in';

/**
 * Who each donation is for, one entry per person (a donation for Ravi & Meena
 * counts for both): key, name, relation and family head. Self → the head.
 */
export function beneficiariesOf(d: ReportDonation, names: Map<string, string>, members: Map<string, ReportMember>): { key: string; name: string; relation: string; head: string }[] {
  const head = headNameOf(d, names);
  const ids = d.family_member_ids?.length ? d.family_member_ids : d.beneficiary_member_id ? [d.beneficiary_member_id] : [];
  if (ids.length) {
    return ids.map((id) => {
      const m = members.get(id);
      return { key: id, name: m?.name || d.in_name_of || 'Family member', relation: relationMeta(m?.relation || (ids.length === 1 ? d.beneficiary_relation : '') || 'Other').en, head };
    });
  }
  const name = (d.in_name_of || '').trim();
  if (d.beneficiary_type === 'whole_family' || name === 'Whole family') return [{ key: `family:${headIdOf(d) || head}`, name: 'Whole family', relation: 'Whole family', head }];
  if (name && d.beneficiary_relation !== 'Self') return [{ key: `name:${name.toLowerCase()}|${headIdOf(d)}`, name, relation: relationMeta(d.beneficiary_relation || '').en || 'Other name', head }];
  return [{ key: `self:${headIdOf(d) || head}`, name: head, relation: 'Self', head }];
}

/** By family member: each person a donation was for (Self = the head), with the relation and family head. */
export function byMember(list: ReportDonation[], names: Map<string, string>, members: Map<string, ReportMember>): ReportTable {
  const sums = new Map<string, { name: string; relation: string; head: string; count: number; amount: number }>();
  for (const d of list) {
    const people = beneficiariesOf(d, names, members);
    // The amount is shared between the people it was for, so the total still adds up.
    const share = amt(d) / people.length;
    for (const p of people) {
      const s = sums.get(p.key) || { name: p.name, relation: p.relation, head: p.head, count: 0, amount: 0 };
      s.count++; s.amount += share;
      sums.set(p.key, s);
    }
  }
  const rows = Array.from(sums.values()).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name))
    .map((s) => [s.name, s.relation, s.head, s.count, Math.round(s.amount)]);
  return { name: 'By member', columns: ['For', 'Relation', 'Family head', 'Donations', 'Amount'], rows, money: [4], total: ['Total', '', '', list.length, list.reduce((a, d) => a + amt(d), 0)] };
}

/** By relation: Self, Daughter, Father, Whole family, … (amount shared as in byMember). */
export function byRelation(list: ReportDonation[], names: Map<string, string>, members: Map<string, ReportMember>): ReportTable {
  const sums = new Map<string, { count: number; amount: number }>();
  for (const d of list) {
    const people = beneficiariesOf(d, names, members);
    const share = amt(d) / people.length;
    for (const rel of Array.from(new Set(people.map((p) => p.relation)))) {
      const n = people.filter((p) => p.relation === rel).length;
      const s = sums.get(rel) || { count: 0, amount: 0 };
      s.count++; s.amount += share * n;
      sums.set(rel, s);
    }
  }
  const rows = Array.from(sums.entries()).sort((a, b) => b[1].amount - a[1].amount || a[0].localeCompare(b[0])).map(([k, s]) => [k, s.count, Math.round(s.amount)]);
  return { name: 'By relation', columns: ['Relation', 'Donations', 'Amount'], rows, money: [2], total: ['Total', list.length, list.reduce((a, d) => a + amt(d), 0)] };
}

/** By Donation Reason (master), without notes: Birthday, Death Anniversary / Memorial, … */
export function byReasonMaster(list: ReportDonation[]): ReportTable {
  const sums = new Map<string, { count: number; amount: number }>();
  for (const d of list) {
    const r = reasonMeta(reasonIdFor(d));
    const k = r ? `${r.icon} ${r.name_en}` : 'Other';
    const s = sums.get(k) || { count: 0, amount: 0 };
    s.count++; s.amount += amt(d);
    sums.set(k, s);
  }
  const rows = Array.from(sums.entries()).sort((a, b) => b[1].amount - a[1].amount || a[0].localeCompare(b[0])).map(([k, s]) => [k, s.count, s.amount]);
  return { name: 'By reason', columns: ['Reason', 'Donations', 'Amount'], rows, money: [2], total: ['Total', list.length, list.reduce((a, d) => a + amt(d), 0)] };
}

export interface ReportFilter { head?: string; relation?: string; reason?: string; member?: string }

/** Only donations matching the chosen family head / relation / reason / member (empty = all). */
export function filterReport<D extends ReportDonation>(list: D[], f: ReportFilter, names: Map<string, string>, members: Map<string, ReportMember>): D[] {
  return list.filter((d) => {
    if (f.head && headIdOf(d) !== f.head) return false;
    if (f.reason && reasonIdFor(d) !== f.reason) return false;
    if (f.relation || f.member) {
      const people = beneficiariesOf(d, names, members);
      if (f.relation && !people.some((p) => p.relation === f.relation)) return false;
      if (f.member && !people.some((p) => p.key === f.member)) return false;
    }
    return true;
  });
}

export function byReason(list: ReportDonation[]): ReportTable {
  const sums = new Map<string, { count: number; amount: number }>();
  for (const d of list) {
    const k = reasonOf(d) || 'Other';
    const s = sums.get(k) || { count: 0, amount: 0 };
    s.count++; s.amount += amt(d);
    sums.set(k, s);
  }
  const rows = Array.from(sums.entries()).sort((a, b) => b[1].amount - a[1].amount || a[0].localeCompare(b[0])).map(([k, s]) => [k, s.count, s.amount]);
  return { name: 'By type', columns: ['Reason / type', 'Donations', 'Amount'], rows, money: [2], total: ['Total', list.length, list.reduce((a, d) => a + amt(d), 0)] };
}

export function bySponsor(list: ReportDonation[], names: Map<string, string>): ReportTable {
  const sums = new Map<string, { name: string; count: number; amount: number; last: string }>();
  for (const d of list) {
    const id = d.monthly_sponsor_id || d.sponsor_id || `walkin:${(d.sponsor_name || 'Walk-in').trim().toLowerCase()}`;
    const name = (d.monthly_sponsor_id && names.get(d.monthly_sponsor_id)) || (d.sponsor_id && names.get(d.sponsor_id)) || d.sponsor_name || 'Walk-in';
    const s = sums.get(id) || { name, count: 0, amount: 0, last: '' };
    s.count++; s.amount += amt(d);
    if (d.donation_date > s.last) s.last = d.donation_date;
    sums.set(id, s);
  }
  const rows = Array.from(sums.values()).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name)).map((s) => [s.name, s.count, s.amount, s.last]);
  return { name: 'By sponsor', columns: ['Sponsor', 'Donations', 'Amount', 'Last donation'], rows, money: [2], total: ['Total', list.length, list.reduce((a, d) => a + amt(d), 0), ''] };
}

export interface UnpaidSponsor { id: string; name: string; phone: string | null; monthly_amount: number | null; payment_day: number | null; start_date: string | null; status: string; deleted_at?: string | null }

/**
 * Active monthly sponsors (started by the end of the month) with no received
 * donation in that month, with their last payment.
 */
export function unpaidMonthly(sponsors: UnpaidSponsor[], donations: ReportDonation[], month: string): ReportTable & { sponsors: UnpaidSponsor[] } {
  const [y, m] = month.split('-').map(Number);
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const paid = new Set<string>();
  const last = new Map<string, string>();
  for (const d of donations) {
    if (!d.monthly_sponsor_id || d.received === false || d.deleted_at) continue;
    if (d.donation_date.slice(0, 7) === month) paid.add(d.monthly_sponsor_id);
    if (d.donation_date <= end && d.donation_date > (last.get(d.monthly_sponsor_id) || '')) last.set(d.monthly_sponsor_id, d.donation_date);
  }
  const list = sponsors
    .filter((s) => s.status === 'active' && !s.deleted_at && (!s.start_date || s.start_date <= end) && !paid.has(s.id))
    .sort((a, b) => (a.payment_day || 99) - (b.payment_day || 99) || a.name.localeCompare(b.name));
  const rows = list.map((s) => [s.name, s.phone || '', s.payment_day || '', Number(s.monthly_amount) || 0, last.get(s.id) || 'Never']);
  return {
    name: `Unpaid ${monthTitle(month)}`, columns: ['Monthly sponsor', 'Phone', 'Payment day', 'Monthly amount', 'Last paid'], rows, money: [3],
    total: ['Total', `${list.length} sponsors`, '', list.reduce((a, s) => a + (Number(s.monthly_amount) || 0), 0), ''], sponsors: list,
  };
}

/** CSV rows for one table: header, rows, total. */
export function tableCsvRows(t: ReportTable): Cell[][] {
  return [t.columns, ...t.rows, ...(t.total ? [t.total] : [])];
}

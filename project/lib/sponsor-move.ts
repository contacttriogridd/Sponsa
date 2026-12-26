/**
 * Sponsor actions (26 Dec 2026): what moves between Sponsors and Monthly
 * Sponsors, what is kept but has no field in the new list, what staff must
 * fill in, and the bilingual labels. Pure, so it can be tested; the move itself
 * runs in the database as one transaction (move_sponsor, migration 00040).
 */

import { toE164 } from '@/lib/phone';

export type SponsorKind = 'sponsor' | 'monthly';

/** Bilingual labels, in the app's "English · Tamil" style. */
export const ACTION_LABELS = {
  menu: 'Actions · செயல்கள்',
  edit: 'Edit · திருத்து',
  toMonthly: 'Move to Monthly Sponsors · மாத நன்கொடையாளராக மாற்று',
  toSponsors: 'Move to Sponsors · பொது நன்கொடையாளராக மாற்று',
  category: 'Change category · வகையை மாற்று',
  delete: 'Delete · நீக்கு',
  restore: 'Restore · மீட்டமை',
  history: 'History · வரலாறு',
  selectAll: 'Select all · அனைத்தையும் தேர்வு',
  selected: 'selected · தேர்வு',
  move: 'Move · மாற்று',
  moveAnyway: 'Move anyway · இருந்தாலும் மாற்று',
  cancel: 'Cancel · ரத்து',
  deletedSponsors: 'Deleted sponsors · நீக்கப்பட்ட நன்கொடையாளர்கள்',
} as const;

export const KIND_LABELS: Record<SponsorKind, string> = {
  sponsor: 'Sponsors · பொது நன்கொடையாளர்கள்',
  monthly: 'Monthly Sponsors · மாத நன்கொடையாளர்கள்',
};

export const otherKind = (k: SponsorKind): SponsorKind => (k === 'sponsor' ? 'monthly' : 'sponsor');

/** The menu label for moving out of a list. */
export const moveLabel = (from: SponsorKind) => (from === 'sponsor' ? ACTION_LABELS.toMonthly : ACTION_LABELS.toSponsors);

// ---- What a move carries over and what it keeps --------------------------------------------

export interface MoveSponsorRow {
  full_name: string;
  title?: string | null;
  preferred_name?: string | null;
  phone: string | null;
  whatsapp: string | null;
  email?: string | null;
  dob: string | null;
  address: string | null;
  city?: string | null;
  district?: string | null;
  state?: string | null;
  occupation?: string | null;
  company?: string | null;
  notes: string | null;
  sponsor_category?: string | null;
  sponsorship_amount?: number | null;
  payment_mode?: string | null;
}

export interface MoveMonthlyRow {
  name: string;
  phone: string | null;
  dob: string | null;
  address?: string | null;
  notes: string | null;
  monthly_amount: number | null;
  payment_mode?: string | null;
  star: number | null;
  raasi: number | null;
  payment_day: number | null;
  reminder_recurrence?: string | null;
  sponsor_events?: unknown;
  start_date?: string | null;
  status?: string | null;
}

export interface MoveOccasion {
  occasion_type_key?: string | null;
  occasion_type: string;
  occasion_name_en?: string | null;
  person_name: string;
  occasion_date: string | null;
  active: boolean;
}

export interface MoveFamilyMember { name: string; star?: number | null; raasi?: number | null }

export interface MovePlan {
  /** Copied into the new list. */
  carried: string[];
  /** Kept stored with the old record (no field in the new list); restored on a move back. */
  kept: string[];
}

const filled = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== '';
const BIRTHDAY_KEYS = ['self_birthday', 'family_birthday'];
/** One form for comparing numbers: E.164 when valid, else the digits. */
const phoneKey = (p: string) => toE164(p) || p.replace(/\D/g, '');
const short = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');

/** Sponsors → Monthly Sponsors. */
export function planToMonthly(s: MoveSponsorRow, family: MoveFamilyMember[], occasions: MoveOccasion[], counts: { donations: number; messages: number }): MovePlan {
  const carried: string[] = ['Name'];
  const kept: string[] = [];
  const phones = [s.whatsapp, s.phone].filter(filled) as string[];
  if (phones.length) carried.push('Mobile');
  if (phones.length === 2 && phoneKey(phones[0]) !== phoneKey(phones[1])) kept.push('Alternate mobile');
  const ownBirthday = occasions.some((o) => o.active && o.occasion_type_key === 'self_birthday' && o.occasion_date);
  if (filled(s.dob) || ownBirthday) carried.push('Date of birth');
  if ([s.address, s.city, s.district, s.state].some(filled)) carried.push('Address');
  if (filled(s.notes)) carried.push('Notes');
  if (s.sponsorship_amount != null) carried.push('Amount');
  if (s.payment_mode && ['Cash', 'UPI', 'Bank Transfer'].includes(s.payment_mode)) carried.push('Payment mode');
  else if (filled(s.payment_mode)) kept.push(`Payment mode (${s.payment_mode})`);
  if (family.length) carried.push(`Family members (${family.length})`);
  if (counts.donations) carried.push(`Donation history (${counts.donations}) — stays linked`);
  if (counts.messages) carried.push(`Message history (${counts.messages})`);
  if (filled(s.email)) kept.push('Email');
  if (filled(s.title)) kept.push('Title');
  if (filled(s.preferred_name)) kept.push('Preferred name');
  if (filled(s.occupation) || filled(s.company)) kept.push('Occupation / company');
  if (filled(s.sponsor_category)) kept.push(`Category (${s.sponsor_category})`);
  // Monthly Sponsors keep birthdays as dates of birth; other events have no field there.
  for (const o of occasions.filter((x) => x.active && !BIRTHDAY_KEYS.includes(x.occasion_type_key || ''))) {
    const what = o.occasion_name_en || o.occasion_type;
    kept.push(`${what}${o.person_name ? ` — ${o.person_name}` : ''}${o.occasion_date ? ` (${short(o.occasion_date)})` : ''}`);
  }
  return { carried, kept };
}

/** Monthly Sponsors → Sponsors. */
export function planToSponsors(m: MoveMonthlyRow, family: MoveFamilyMember[], counts: { donations: number; messages: number }): MovePlan {
  const carried: string[] = ['Name'];
  const kept: string[] = [];
  if (filled(m.phone)) carried.push('Mobile');
  if (filled(m.dob)) carried.push('Date of birth (Birthday event)');
  if (filled(m.address)) carried.push('Address');
  if (filled(m.notes)) carried.push('Notes');
  if (m.monthly_amount != null) carried.push('Amount');
  if (filled(m.payment_mode)) carried.push('Payment mode');
  if (family.length) carried.push(`Family members (${family.length}) — birthdays become events`);
  if (counts.donations) carried.push(`Donation history (${counts.donations}) — stays linked`);
  if (counts.messages) carried.push(`Message history (${counts.messages})`);
  if (m.star != null || m.raasi != null) kept.push('Natchathiram / Raasi');
  if (m.payment_day != null) kept.push(`Payment day (${m.payment_day})`);
  if (m.reminder_recurrence && m.reminder_recurrence !== 'monthly') kept.push(`Monthly reminder (${m.reminder_recurrence})`);
  if (Array.isArray(m.sponsor_events) && m.sponsor_events.length) kept.push(`Monthly events (${m.sponsor_events.length})`);
  if (filled(m.start_date)) kept.push('Monthly start date');
  if (m.status && m.status !== 'active') kept.push(`Status (${m.status})`);
  const starred = family.filter((f) => f.star != null || f.raasi != null).length;
  if (starred) kept.push(`Family members' Natchathiram / Raasi (${starred})`);
  return { carried, kept };
}

// ---- What staff must fill in -------------------------------------------------------------------

export interface MoveDetails {
  /** Both directions; optional (empty = not set). */
  amount?: string;
  /** To Monthly (optional). */
  star?: number | null;
  raasi?: number | null;
  payment_day?: string;
  reminder_recurrence?: string;
  /** To Sponsors. */
  whatsapp?: string;
  sponsor_category?: string;
}

/**
 * Fields the new list needs that are still empty. Sponsors need a mobile number and a
 * category (as the Add Sponsor form does); Monthly Sponsors need only a name. The amount is
 * never required. `existing` is the person's earlier record in the target list, if any.
 */
export function missingForMove(from: SponsorKind, phone: string | null, d: MoveDetails, existing?: { phone?: string | null; category?: string | null } | null): string[] {
  if (from === 'sponsor') return [];
  const missing: string[] = [];
  if (!filled(d.whatsapp) && !filled(phone) && !filled(existing?.phone)) missing.push('Mobile (WhatsApp) · கைபேசி');
  const cat = filled(d.sponsor_category) ? d.sponsor_category : existing?.category && existing.category !== 'Monthly' ? existing.category : '';
  if (!cat) missing.push('Category · வகை');
  return missing;
}

/** Amount text → number, or null when empty. Invalid text is an error (amounts are optional but must be > 0). */
export function parseMoveAmount(text: string | undefined): { value: number | null; error?: string } {
  const t = (text || '').trim();
  if (!t) return { value: null };
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) return { value: null, error: 'Amount must be more than 0, or left empty.' };
  return { value: n };
}

/** The details sent to move_sponsor (empty values left out so the database keeps what it has). */
export function moveDetailsPayload(from: SponsorKind, d: MoveDetails, plan: MovePlan): Record<string, unknown> {
  const out: Record<string, unknown> = { kept: plan.kept, carried: plan.carried };
  const amount = parseMoveAmount(d.amount);
  out.amount = amount.value;
  if (from === 'sponsor') {
    if (d.star != null) out.star = d.star;
    if (d.raasi != null) out.raasi = d.raasi;
    if (filled(d.payment_day)) out.payment_day = Number(d.payment_day);
    if (filled(d.reminder_recurrence)) out.reminder_recurrence = d.reminder_recurrence;
  } else {
    if (filled(d.whatsapp)) out.whatsapp = d.whatsapp;
    if (filled(d.sponsor_category)) out.sponsor_category = d.sponsor_category;
  }
  return out;
}

// ---- Same phone number in the other list -----------------------------------------------------

export interface PhoneOwner { id: string; name: string; phones: (string | null | undefined)[] }

/** Records in the target list with one of these numbers (family members can share a number: a warning, not a block). */
export function samePhone(phones: (string | null | undefined)[], others: PhoneOwner[], exceptIds: string[] = []): PhoneOwner[] {
  const mine = new Set(phones.filter(filled).map((p) => phoneKey(p as string)).filter(Boolean));
  if (!mine.size) return [];
  return others.filter((o) => !exceptIds.includes(o.id) && o.phones.some((p) => filled(p) && mine.has(phoneKey(p as string))));
}

// ---- Bulk results -------------------------------------------------------------------------------

export interface BulkResult { id: string; name: string; ok: boolean; reason?: string }

/** "3 moved · 1 needs details". */
export function bulkSummary(results: BulkResult[], verb: string): string {
  const ok = results.filter((r) => r.ok).length;
  const failed = results.length - ok;
  return `${ok} ${verb}${failed ? ` · ${failed} need${failed === 1 ? 's' : ''} details or failed` : ''}`;
}

/** A readable message for a database error from the sponsor actions. */
export function actionError(err: { code?: string; message?: string } | null | undefined): string {
  if (!err) return '';
  if (err.code === 'PGRST202' || /function .* does not exist|column .*(deleted_at|moved_at).* does not exist/i.test(err.message || '')) {
    return 'This needs database migration 00040. Run it in the Supabase SQL Editor, then try again.';
  }
  return (err.message || 'Something went wrong. Please try again.').replace(/^.*?ERROR:\s*/, '');
}

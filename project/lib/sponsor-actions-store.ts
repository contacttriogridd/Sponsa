/**
 * Sponsor actions (26 Dec 2026): loads what the Move / Delete windows show and
 * calls the database functions from migration 00040 (each one transaction,
 * role checked on the server). Supabase only; the rules are in lib/sponsor-move.
 */

import { supabase } from '@/lib/supabase/client';
import { toE164 } from '@/lib/phone';
import {
  planToMonthly, planToSponsors, samePhone, actionError,
  type MoveDetails, type MovePlan, type PhoneOwner, type SponsorKind,
} from '@/lib/sponsor-move';
import type { AuditEntry } from '@/lib/activity';
import type { MonthlySponsor, Sponsor } from '@/lib/types';

export interface MoveContext {
  from: SponsorKind;
  id: string;
  name: string;
  /** Main number (Sponsors: WhatsApp, else alternate). */
  phone: string | null;
  plan: MovePlan;
  /** The same person's earlier record in the other list (hidden by an earlier move, or already in both lists). */
  existing: { id: string; name: string; phone: string | null; category: string | null } | null;
  /** Other records in the target list with the same number. */
  duplicates: PhoneOwner[];
  prefill: MoveDetails;
  donationCount: number;
}

const quoted = (list: string[]) => list.map((p) => `"${p}"`).join(',');
const isSelf = (rel: string | null | undefined) => (rel || '').trim().toLowerCase() === 'self';

export async function loadMoveContext(from: SponsorKind, id: string): Promise<MoveContext> {
  if (from === 'sponsor') {
    const [s, fam, occ, dons, msgs, cp] = await Promise.all([
      supabase.from('sponsors').select('*').eq('id', id).single(),
      supabase.from('family_members').select('full_name, active, deleted_at').eq('sponsor_id', id),
      supabase.from('special_occasions').select('occasion_type_key, occasion_type, occasion_name_en, person_name, occasion_date, active').eq('sponsor_id', id).eq('active', true),
      supabase.from('donations').select('id', { count: 'exact', head: true }).eq('sponsor_id', id),
      supabase.from('message_logs').select('id', { count: 'exact', head: true }).eq('sponsor_id', id),
      supabase.from('monthly_sponsors').select('*').or(`moved_to_sponsor_id.eq.${id},and(sponsor_id.eq.${id},deleted_at.is.null)`),
    ]);
    if (s.error || !s.data) throw new Error(actionError(s.error) || 'Sponsor not found.');
    const sp = s.data as Sponsor;
    const family = ((fam.data || []) as { full_name: string; active?: boolean; deleted_at?: string | null }[])
      .filter((f) => f.active !== false && !f.deleted_at).map((f) => ({ name: f.full_name }));
    const counterpart = ((cp.data || []) as (MonthlySponsor & { moved_to_sponsor_id?: string | null })[])
      .find((m) => m.moved_to_sponsor_id === id || isSelf(m.relationship)) || null;
    const phones = [sp.whatsapp, sp.phone].map((p) => toE164(p)).filter(Boolean) as string[];
    let duplicates: PhoneOwner[] = [];
    if (phones.length) {
      const { data } = await supabase.from('monthly_sponsors').select('id, name, phone').is('deleted_at', null).in('phone', phones);
      duplicates = samePhone(phones, ((data || []) as { id: string; name: string; phone: string | null }[]).map((m) => ({ id: m.id, name: m.name, phones: [m.phone] })), counterpart ? [counterpart.id] : []);
    }
    return {
      from, id, name: sp.full_name, phone: sp.whatsapp || sp.phone,
      plan: planToMonthly(sp, family, (occ.data || []) as never[], { donations: dons.count || 0, messages: msgs.count || 0 }),
      existing: counterpart ? { id: counterpart.id, name: counterpart.name, phone: counterpart.phone, category: 'Monthly' } : null,
      duplicates,
      prefill: {
        amount: String(sp.sponsorship_amount ?? counterpart?.monthly_amount ?? ''),
        star: counterpart?.star ?? null, raasi: counterpart?.raasi ?? null,
        payment_day: counterpart?.payment_day ? String(counterpart.payment_day) : '',
        reminder_recurrence: counterpart?.reminder_recurrence || 'monthly',
      },
      donationCount: dons.count || 0,
    };
  }

  const [m, fam, dons, msgs, back] = await Promise.all([
    supabase.from('monthly_sponsors').select('*').eq('id', id).single(),
    supabase.from('monthly_family_members').select('name, star, raasi, active, deleted_at').eq('monthly_sponsor_id', id),
    supabase.from('donations').select('id', { count: 'exact', head: true }).eq('monthly_sponsor_id', id),
    supabase.from('message_logs').select('id', { count: 'exact', head: true }).eq('monthly_sponsor_id', id),
    supabase.from('sponsors').select('*').eq('moved_to_monthly_id', id).limit(1),
  ]);
  if (m.error || !m.data) throw new Error(actionError(m.error) || 'Monthly sponsor not found.');
  const ms = m.data as MonthlySponsor;
  const family = ((fam.data || []) as { name: string; star: number | null; raasi: number | null; active?: boolean; deleted_at?: string | null }[])
    .filter((f) => f.active !== false && !f.deleted_at);
  let counterpart = ((back.data || []) as Sponsor[])[0] || null;
  if (!counterpart && ms.sponsor_id && isSelf(ms.relationship)) {
    const { data } = await supabase.from('sponsors').select('*').eq('id', ms.sponsor_id).maybeSingle();
    const s = data as (Sponsor & { deleted_at?: string | null; moved_at?: string | null }) | null;
    // A deleted (not moved) sponsor is not used again; a new one is made.
    if (s && (!s.deleted_at || s.moved_at)) counterpart = s;
  }
  const phones = [toE164(ms.phone)].filter(Boolean) as string[];
  let duplicates: PhoneOwner[] = [];
  if (phones.length) {
    const { data } = await supabase.from('sponsors').select('id, full_name, phone, whatsapp').is('deleted_at', null)
      .or(`phone.in.(${quoted(phones)}),whatsapp.in.(${quoted(phones)})`);
    duplicates = samePhone(phones, ((data || []) as { id: string; full_name: string; phone: string | null; whatsapp: string | null }[])
      .map((s) => ({ id: s.id, name: s.full_name, phones: [s.whatsapp, s.phone] })), counterpart ? [counterpart.id] : []);
  }
  return {
    from, id, name: ms.name, phone: ms.phone,
    plan: planToSponsors(ms, family, { donations: dons.count || 0, messages: msgs.count || 0 }),
    existing: counterpart ? { id: counterpart.id, name: counterpart.full_name, phone: counterpart.whatsapp || counterpart.phone, category: counterpart.sponsor_category || null } : null,
    duplicates,
    prefill: {
      amount: String(ms.monthly_amount ?? counterpart?.sponsorship_amount ?? ''),
      whatsapp: '',
      sponsor_category: counterpart?.sponsor_category && counterpart.sponsor_category !== 'Monthly' ? counterpart.sponsor_category : '',
    },
    donationCount: dons.count || 0,
  };
}

export interface MoveResult { kind: SponsorKind; id: string; reused: boolean }

/** Runs the whole move in one database transaction. */
export async function moveSponsor(from: SponsorKind, id: string, details: Record<string, unknown>): Promise<MoveResult> {
  const { data, error } = await supabase.rpc('move_sponsor', { p_kind: from, p_id: id, p_details: details });
  if (error) throw new Error(actionError(error));
  return data as MoveResult;
}

/** Soft delete (Admin only, checked by the database too). */
export async function deleteSponsor(kind: SponsorKind, id: string): Promise<void> {
  const { error } = await supabase.rpc('delete_sponsor', { p_kind: kind, p_id: id });
  if (error) throw new Error(actionError(error));
}

export async function restoreSponsor(kind: SponsorKind, id: string): Promise<void> {
  const { error } = await supabase.rpc('restore_sponsor', { p_kind: kind, p_id: id });
  if (error) throw new Error(actionError(error));
}

/** Makes reminders for the change just saved (same window as the dashboard). Never throws. */
export async function refreshReminders(): Promise<void> {
  await supabase.rpc('refresh_due_reminders').then(() => undefined, () => undefined);
}

export async function donationCount(kind: SponsorKind, id: string): Promise<number> {
  const { count } = await supabase.from('donations').select('id', { count: 'exact', head: true }).eq(kind === 'sponsor' ? 'sponsor_id' : 'monthly_sponsor_id', id);
  return count || 0;
}

/**
 * History for one person: their record, their events and family members, and the same
 * person's record in the other list (moves leave one entry on each side).
 */
export async function loadSponsorHistory(kind: SponsorKind, id: string): Promise<AuditEntry[]> {
  const ids = new Set<string>([id]);
  if (kind === 'sponsor') {
    const [o, f, m] = await Promise.all([
      supabase.from('special_occasions').select('id').eq('sponsor_id', id),
      supabase.from('family_members').select('id').eq('sponsor_id', id),
      supabase.from('monthly_sponsors').select('id, relationship, moved_to_sponsor_id').or(`moved_to_sponsor_id.eq.${id},sponsor_id.eq.${id}`),
    ]);
    for (const r of [...(o.data || []), ...(f.data || [])]) ids.add(r.id as string);
    for (const r of (m.data || []) as { id: string; relationship: string | null; moved_to_sponsor_id: string | null }[]) {
      if (r.moved_to_sponsor_id === id || isSelf(r.relationship)) ids.add(r.id);
    }
  } else {
    const [f, s, own] = await Promise.all([
      supabase.from('monthly_family_members').select('id').eq('monthly_sponsor_id', id),
      supabase.from('sponsors').select('id').eq('moved_to_monthly_id', id),
      supabase.from('monthly_sponsors').select('sponsor_id, relationship, moved_to_sponsor_id').eq('id', id).maybeSingle(),
    ]);
    for (const r of [...(f.data || []), ...(s.data || [])]) ids.add(r.id as string);
    const me = own.data as { sponsor_id: string | null; relationship: string | null; moved_to_sponsor_id: string | null } | null;
    if (me?.moved_to_sponsor_id) ids.add(me.moved_to_sponsor_id);
    if (me?.sponsor_id && isSelf(me.relationship)) ids.add(me.sponsor_id);
  }
  const { data, error } = await supabase.from('audit_logs').select('id, user_name, action, entity_type, entity_id, summary, details, created_at')
    .in('entity_id', Array.from(ids)).order('created_at', { ascending: false }).limit(200);
  if (error) throw new Error(actionError(error));
  return (data || []) as AuditEntry[];
}

/**
 * Relation and Donation Reason masters (Settings; migration 00038), smart
 * labels ("Daughter's Birthday · மகள் பிறந்தநாள்"), who a donation is for
 * ("Magizh", "Ravi & Meena", "Whole family"), and the occasion suggestion.
 * Built-in lists are used until the masters are loaded (or before the
 * migration). Pure, so it can be tested.
 */

export interface RelationRow { key: string; name_en: string; name_ta: string; sort_order?: number; active: boolean; builtin?: boolean }

export interface ReasonRow {
  key: string;
  name_en: string;
  name_ta: string;
  icon: string;
  colour?: string | null;
  is_yearly: boolean;
  per_person: boolean;
  occasion_category: 'birthday' | 'anniversary' | 'remembrance' | 'other' | null;
  lead_days?: number | null;
  template_en?: string | null;
  template_ta?: string | null;
  needs_note: boolean;
  sort_order?: number;
  active: boolean;
  builtin?: boolean;
}

const R = (key: string, name_en: string, name_ta: string, sort_order: number): RelationRow => ({ key, name_en, name_ta, sort_order, active: true, builtin: true });
export const DEFAULT_RELATIONS: RelationRow[] = [
  R('self', 'Self', 'தானே', 1), R('wife', 'Wife', 'மனைவி', 2), R('husband', 'Husband', 'கணவர்', 3), R('son', 'Son', 'மகன்', 4),
  R('daughter', 'Daughter', 'மகள்', 5), R('father', 'Father', 'தந்தை', 6), R('mother', 'Mother', 'தாய்', 7), R('grandfather', 'Grandfather', 'தாத்தா', 8),
  R('grandmother', 'Grandmother', 'பாட்டி', 9), R('grandson', 'Grandson', 'பேரன்', 10), R('granddaughter', 'Granddaughter', 'பேத்தி', 11),
  R('brother', 'Brother', 'சகோதரர்', 12), R('sister', 'Sister', 'சகோதரி', 13), R('father_in_law', 'Father-in-law', 'மாமனார்', 14),
  R('mother_in_law', 'Mother-in-law', 'மாமியார்', 15), R('son_in_law', 'Son-in-law', 'மருமகன்', 16), R('daughter_in_law', 'Daughter-in-law', 'மருமகள்', 17),
  R('uncle', 'Uncle', 'மாமா', 18), R('aunt', 'Aunt', 'அத்தை', 19), R('nephew', 'Nephew', 'மருமகன் (சகோதர மகன்)', 20), R('niece', 'Niece', 'மருமகள் (சகோதர மகள்)', 21),
  R('friend', 'Friend', 'நண்பர்', 22), R('other', 'Other', 'மற்றவை', 23), R('spouse', 'Spouse', 'வாழ்க்கைத் துணை', 24), R('grandchild', 'Grandchild', 'பேரக்குழந்தை', 25),
];

const Q = (key: string, name_en: string, name_ta: string, icon: string, o: Partial<ReasonRow>, sort_order: number): ReasonRow => ({
  key, name_en, name_ta, icon, is_yearly: false, per_person: false, occasion_category: null, needs_note: false, active: true, builtin: true, sort_order, ...o,
});
export const DEFAULT_REASONS: ReasonRow[] = [
  Q('birthday', 'Birthday', 'பிறந்தநாள்', '🎂', { is_yearly: true, per_person: true, occasion_category: 'birthday' }, 1),
  Q('first_birthday', 'First Birthday', 'முதல் பிறந்தநாள்', '🧁', { per_person: true, occasion_category: 'birthday' }, 2),
  Q('wedding_anniversary', 'Wedding Anniversary', 'திருமண நாள்', '💍', { is_yearly: true, occasion_category: 'anniversary' }, 3),
  Q('death_anniversary', 'Death Anniversary / Memorial', 'நினைவு நாள்', '🪔', { is_yearly: true, per_person: true, occasion_category: 'remembrance' }, 4),
  Q('thithi', 'Thithi / Thevasam', 'திதி / திவசம்', '🙏', { is_yearly: true, per_person: true, occasion_category: 'remembrance' }, 5),
  Q('amavasai', 'Amavasai', 'அமாவாசை', '🌑', {}, 6),
  Q('pournami', 'Pournami', 'பௌர்ணமி', '🌕', {}, 7),
  Q('monthly_sponsorship', 'Monthly Sponsorship', 'மாதாந்திர நன்கொடை', '🗓️', {}, 8),
  Q('annadhanam', 'Annadhanam', 'அன்னதானம்', '🍛', {}, 9),
  Q('naming_ceremony', 'Naming Ceremony', 'பெயர் சூட்டு விழா', '👶', { per_person: true }, 10),
  Q('ear_piercing', 'Ear Piercing', 'காது குத்து', '✨', { per_person: true }, 11),
  Q('house_warming', 'House Warming', 'கிரகப்பிரவேசம்', '🏠', {}, 12),
  Q('marriage', 'Marriage', 'திருமணம்', '💐', { per_person: true }, 13),
  Q('success', 'Exam / Job Success', 'தேர்வு / வேலை வெற்றி', '🎓', { per_person: true }, 14),
  Q('thanksgiving', 'Recovery from Illness / Thanksgiving', 'நன்றிக் காணிக்கை', '🙏', { per_person: true }, 15),
  Q('vallalar_special_day', 'Vallalar special days (Thai Poosam, Vallalar Jayanthi)', 'வள்ளலார் சிறப்பு நாட்கள்', '🪷', {}, 16),
  Q('general_donation', 'General Donation', 'பொது நன்கொடை', '💝', {}, 17),
  Q('other', 'Other', 'மற்றவை', '✨', { needs_note: true }, 18),
];

let relations: RelationRow[] = DEFAULT_RELATIONS;
let reasons: ReasonRow[] = DEFAULT_REASONS;

/** The masters as loaded from Settings (empty / missing → built-in lists). */
export function applyDonationMasters(rel: RelationRow[] | null | undefined, rea: ReasonRow[] | null | undefined): void {
  const bySort = <T extends { sort_order?: number; name_en: string }>(a: T, b: T) => (a.sort_order ?? 100) - (b.sort_order ?? 100) || a.name_en.localeCompare(b.name_en);
  relations = rel?.length ? [...rel].sort(bySort) : DEFAULT_RELATIONS;
  reasons = rea?.length ? [...rea].sort(bySort) : DEFAULT_REASONS;
}

/** Offered for new entries: switched-off ones are hidden (old records keep theirs). */
export const activeRelations = (): RelationRow[] => relations.filter((r) => r.active);
export const activeReasons = (): ReasonRow[] => reasons.filter((r) => r.active);
export const allReasons = (): ReasonRow[] => reasons;

export const masterKey = (name: string) => name.trim().toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

/** A relation as saved on a family member ("Daughter", "Spouse", a renamed one…): its master row, or the text itself. */
export function relationMeta(text: string | null | undefined): { key: string; en: string; ta: string } {
  const t = (text || '').trim();
  if (!t) return { key: '', en: '', ta: '' };
  const k = masterKey(t);
  const row = relations.find((r) => r.key === k || r.name_en.toLowerCase() === t.toLowerCase()) || DEFAULT_RELATIONS.find((r) => r.key === k);
  return row ? { key: row.key, en: row.name_en, ta: row.name_ta } : { key: k, en: t, ta: t };
}

/** Saved reason text from before the masters (donations.reason) → reason key. */
const LEGACY: Record<string, string> = {
  birthday: 'birthday', 'wedding anniversary': 'wedding_anniversary', 'memorial / death anniversary': 'death_anniversary',
  'death anniversary / memorial': 'death_anniversary', amavasai: 'amavasai', pournami: 'pournami', 'monthly sponsorship': 'monthly_sponsorship',
  thanksgiving: 'thanksgiving', 'general donation': 'general_donation', other: 'other',
};

/** Same rule as migration 00038's backfill: the saved reason, else the category, else General Donation. */
export function reasonIdFor(d: { reason_id?: string | null; reason?: string | null; sponsor_category?: string | null; monthly_sponsor_id?: string | null }): string {
  if (d.reason_id) return d.reason_id;
  const r = (d.reason || '').trim().toLowerCase();
  if (r && LEGACY[r]) return LEGACY[r];
  const byName = r ? reasons.find((x) => x.name_en.toLowerCase() === r) : null;
  if (byName) return byName.key;
  switch (d.sponsor_category) {
    case 'Birthday': case 'Star Birthday': return 'birthday';
    case 'Wedding Anniversary': return 'wedding_anniversary';
    case 'Memorial (Thithi)': return 'death_anniversary';
    case 'Monthly': return 'monthly_sponsorship';
    case 'Annadhanam': return 'annadhanam';
  }
  if (d.monthly_sponsor_id) return 'monthly_sponsorship';
  return r ? 'other' : 'general_donation';
}

export function reasonMeta(key: string | null | undefined): ReasonRow | null {
  if (!key) return null;
  return reasons.find((r) => r.key === key) || DEFAULT_REASONS.find((r) => r.key === key) || null;
}

/** "Death Anniversary / Memorial" → "Death Anniversary" (for "Father's …"). */
const firstPart = (s: string) => s.split(' / ')[0].replace(/\s*\(.*\)$/, '').trim();

/**
 * Display label: the reason, and for a one-person reason with one family
 * member, "<Relation>'s <Reason>" / "<உறவு> <காரணம்>". Stored separately; built for display only.
 */
export function smartReasonLabel(reasonKey: string | null | undefined, memberRelations: (string | null | undefined)[] = []): { en: string; ta: string } {
  const reason = reasonMeta(reasonKey);
  if (!reason) return { en: '', ta: '' };
  const rels = memberRelations.map((r) => relationMeta(r)).filter((r) => r.key);
  const one = rels.length === 1 && !['self', 'other', 'friend'].includes(rels[0].key) ? rels[0] : null;
  if (reason.per_person && one) return { en: `${one.en}'s ${firstPart(reason.name_en)}`, ta: `${one.ta} ${reason.name_ta}` };
  return { en: reason.name_en, ta: reason.name_ta };
}

export type BeneficiaryType = 'self' | 'family_member' | 'whole_family' | 'other_name';

export const WHOLE_FAMILY_LABEL = 'Whole family';

/** "Magizh", "Ravi & Meena", "Ravi, Meena & Kavin". */
export function joinNames(names: string[]): string {
  const n = names.map((x) => x.trim()).filter(Boolean);
  if (n.length <= 1) return n[0] || '';
  return `${n.slice(0, -1).join(', ')} & ${n[n.length - 1]}`;
}

/**
 * What goes in donations.in_name_of / beneficiary_relation (shown everywhere):
 * the member names, "Whole family", or the typed name; Self leaves them empty.
 */
export function beneficiaryFields(type: BeneficiaryType, members: { id: string; name: string; relation: string }[], otherName = '', otherRelation = ''): {
  beneficiary_type: BeneficiaryType; family_member_ids: string[]; other_beneficiary_name: string | null;
  in_name_of: string | null; beneficiary_member_id: string | null; beneficiary_relation: string | null;
} {
  if (type === 'family_member' && members.length) {
    return {
      beneficiary_type: 'family_member', family_member_ids: members.map((m) => m.id), other_beneficiary_name: null,
      in_name_of: joinNames(members.map((m) => m.name)), beneficiary_member_id: members.length === 1 ? members[0].id : null,
      beneficiary_relation: members.length === 1 ? members[0].relation || null : null,
    };
  }
  if (type === 'whole_family') return { beneficiary_type: 'whole_family', family_member_ids: [], other_beneficiary_name: null, in_name_of: WHOLE_FAMILY_LABEL, beneficiary_member_id: null, beneficiary_relation: null };
  if (type === 'other_name' && otherName.trim()) {
    return { beneficiary_type: 'other_name', family_member_ids: [], other_beneficiary_name: otherName.trim(), in_name_of: otherName.trim(), beneficiary_member_id: null, beneficiary_relation: otherRelation.trim() || null };
  }
  return { beneficiary_type: 'self', family_member_ids: [], other_beneficiary_name: null, in_name_of: null, beneficiary_member_id: null, beneficiary_relation: 'Self' };
}

/** The donation category the reports already use, from the reason. */
export function categoryForReason(key: string): 'Birthday' | 'Wedding Anniversary' | 'Memorial (Thithi)' | 'Monthly' | 'Annadhanam' | 'General' {
  switch (key) {
    case 'birthday': case 'first_birthday': return 'Birthday';
    case 'wedding_anniversary': return 'Wedding Anniversary';
    case 'death_anniversary': case 'thithi': return 'Memorial (Thithi)';
    case 'monthly_sponsorship': return 'Monthly';
    case 'annadhanam': return 'Annadhanam';
    default: return 'General';
  }
}

/** Quick-pick chips: the reasons used most (active ones), topped up with the first in the list. */
export function mostUsedReasons(donations: { reason_id?: string | null }[], n = 6): ReasonRow[] {
  const count = new Map<string, number>();
  for (const d of donations) if (d.reason_id) count.set(d.reason_id, (count.get(d.reason_id) || 0) + 1);
  const act = activeReasons();
  const used = act.filter((r) => count.has(r.key)).sort((a, b) => count.get(b.key)! - count.get(a.key)!);
  return [...used, ...act.filter((r) => !count.has(r.key))].slice(0, n);
}

// ---------------------------------------------------------------- occasions on a family member

export interface MemberOccasion {
  /** null: the family head. */
  memberId: string | null;
  name: string;
  relation: string;
  reasonKey: string;
  /** Next date (YYYY-MM-DD). */
  date: string;
  occasionId?: string | null;
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dayMonth = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

/** Occasion type (as saved) → reason key: birthday / wedding_anniversary / death_anniversary / thithi, else by name. */
export function reasonForOccasion(typeKeyOrName: string | null | undefined, category?: string | null): string {
  const t = (typeKeyOrName || '').toLowerCase();
  const byKey = reasons.find((r) => r.key === t);
  if (byKey) return byKey.key;
  if (t.includes('thithi') || t.includes('thevasam')) return 'thithi';
  if (t.includes('birthday') || category === 'birthday') return 'birthday';
  if (t.includes('wedding') || t === 'anniversary' || category === 'anniversary') return 'wedding_anniversary';
  if (t.includes('death') || t.includes('memorial') || t.includes('remembrance') || t.includes('ninaivu') || category === 'remembrance') return 'death_anniversary';
  const byName = reasons.find((r) => r.name_en.toLowerCase() === t);
  return byName ? byName.key : 'other';
}

/** "🎂 Birthday · 14 Mar · in 92 days" (today / tomorrow / N days ago). */
export function nextOccasionText(o: MemberOccasion, today: string): string {
  const r = reasonMeta(o.reasonKey);
  const d = dayDiff(o.date, today);
  const when = d === 0 ? 'today' : d === 1 ? 'tomorrow' : d > 1 ? `in ${d} days` : d === -1 ? 'yesterday' : `${-d} days ago`;
  return `${r?.icon || '✨'} ${r ? firstPart(r.name_en) : o.reasonKey} · ${dayMonth(o.date)} · ${when}`;
}

/** Each member's next occasion from today (or within the past window). */
export function nextOccasionByMember(occasions: MemberOccasion[], today: string, windowDays = 15): Map<string, MemberOccasion> {
  const out = new Map<string, MemberOccasion>();
  for (const o of occasions) {
    const k = o.memberId || 'self';
    if (dayDiff(o.date, today) < -windowDays) continue;
    const cur = out.get(k);
    if (!cur || Math.abs(dayDiff(o.date, today)) < Math.abs(dayDiff(cur.date, today))) out.set(k, o);
  }
  return out;
}

/**
 * Suggestion: a saved occasion of a selected beneficiary within ±window days
 * of today (nearest first). memberIds: the selected members; ['self'] for the head.
 */
export function suggestReason(occasions: MemberOccasion[], today: string, memberIds: string[], windowDays = 15): MemberOccasion | null {
  if (!memberIds.length) return null;
  return occasions
    .filter((o) => memberIds.includes(o.memberId || 'self'))
    .filter((o) => Math.abs(dayDiff(o.date, today)) <= windowDays)
    .sort((a, b) => Math.abs(dayDiff(a.date, today)) - Math.abs(dayDiff(b.date, today)))[0] || null;
}

/** The yearly date nearest today for a saved date (this year, or next / last year when closer). */
export function nearestYearly(date: string, today: string): string {
  const y = Number(today.slice(0, 4));
  const md = date.slice(5, 10) === '02-29' ? '02-28' : date.slice(5, 10);
  const options = [`${y - 1}-${md}`, `${y}-${md}`, `${y + 1}-${md}`];
  // Upcoming first; past dates only while recent.
  const upcoming = options.filter((d) => dayDiff(d, today) >= -30).sort((a, b) => dayDiff(a, today) - dayDiff(b, today));
  return upcoming[0];
}

/** A donation is for this family member: listed in family_member_ids, or the one beneficiary (before 00038). */
export function isForMember(d: { family_member_ids?: string[] | null; beneficiary_member_id?: string | null }, memberId: string): boolean {
  return (d.family_member_ids || []).includes(memberId) || d.beneficiary_member_id === memberId;
}

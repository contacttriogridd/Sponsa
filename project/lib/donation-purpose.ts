/**
 * Who a donation is for ("In the name of" — Self, a family member or a typed
 * name, with the relation) and why ("Reason / Occasion"). Pure, so the list,
 * details, receipts, dashboard, reports and the acknowledgment all show the
 * same text: "Udhaya Kumar — for Magizh (Daughter) · Birthday".
 */

export const DONATION_REASONS = [
  'Birthday',
  'Wedding Anniversary',
  'Memorial / Death Anniversary',
  'Amavasai',
  'Pournami',
  'Monthly Sponsorship',
  'Thanksgiving',
  'General Donation',
  'Other',
] as const;
export type DonationReason = (typeof DONATION_REASONS)[number];

export const REASON_META: Record<DonationReason, { ta: string; icon: string }> = {
  Birthday: { ta: 'பிறந்தநாள்', icon: '🎂' },
  'Wedding Anniversary': { ta: 'திருமண நாள்', icon: '💍' },
  'Memorial / Death Anniversary': { ta: 'நினைவு நாள்', icon: '🪔' },
  Amavasai: { ta: 'அமாவாசை', icon: '🌑' },
  Pournami: { ta: 'பௌர்ணமி', icon: '🌕' },
  'Monthly Sponsorship': { ta: 'மாதாந்திர நன்கொடை', icon: '🗓️' },
  Thanksgiving: { ta: 'நன்றி செலுத்துதல்', icon: '🙏' },
  'General Donation': { ta: 'பொது நன்கொடை', icon: '💝' },
  Other: { ta: 'பிற', icon: '✨' },
};

export interface PurposeFields {
  in_name_of?: string | null;
  beneficiary_relation?: string | null;
  reason?: string | null;
  reason_detail?: string | null;
}

/** "In the name of" relations offered in the donation form. */
export const BENEFICIARY_RELATIONS: { value: string; ta: string }[] = [
  { value: 'Self', ta: 'தானே' },
  { value: 'Son', ta: 'மகன்' },
  { value: 'Daughter', ta: 'மகள்' },
  { value: 'Wife', ta: 'மனைவி' },
  { value: 'Husband', ta: 'கணவர்' },
  { value: 'Father', ta: 'தந்தை' },
  { value: 'Mother', ta: 'தாய்' },
  { value: 'Grandchild', ta: 'பேரக்குழந்தை' },
  { value: 'Other', ta: 'மற்றவை' },
];

/**
 * A relation as saved in the family tables: regular sponsors' family_members
 * (Wife / Husband / …) or monthly sponsors' monthly_family_members (Spouse,
 * with free text for Other).
 */
export function familyRelationFor(kind: 'regular' | 'monthly', relation: string): { relationship: string; relationship_other: string | null } {
  const known = ['Son', 'Daughter', 'Father', 'Mother', 'Grandchild', 'Brother', 'Sister'];
  if (known.includes(relation)) return { relationship: relation, relationship_other: null };
  if (relation === 'Wife' || relation === 'Husband') return kind === 'monthly' ? { relationship: 'Spouse', relationship_other: null } : { relationship: relation, relationship_other: null };
  return { relationship: 'Other', relationship_other: relation && relation !== 'Other' ? relation : null };
}

/** A sensible starting reason for a donation category (the form's default). */
export function reasonForCategory(category: string | null | undefined): DonationReason | '' {
  switch (category) {
    case 'Birthday':
    case 'Star Birthday':
      return 'Birthday';
    case 'Wedding Anniversary':
      return 'Wedding Anniversary';
    case 'Memorial (Thithi)':
      return 'Memorial / Death Anniversary';
    case 'General':
    case 'Annadhanam':
      return 'General Donation';
    case 'Monthly':
      return 'Monthly Sponsorship';
    default:
      return '';
  }
}

/** "Birthday", "Other: House warming", or the free text alone when "Other" was not picked. */
export function reasonLabel(d: PurposeFields): string {
  const reason = (d.reason || '').trim();
  const detail = (d.reason_detail || '').trim();
  if (!reason) return detail;
  if (!detail) return reason;
  return reason === 'Other' ? detail : `${reason} – ${detail}`;
}

/** "Magizh (Daughter)", "Magizh", "Self" or ''. */
export function beneficiaryLabel(d: PurposeFields): string {
  const name = (d.in_name_of || '').trim();
  const rel = (d.beneficiary_relation || '').trim();
  if (name) return rel && rel !== 'Self' ? `${name} (${rel})` : name;
  return '';
}

/** " — for Magizh (Daughter) · Birthday", " — for Amma", " · Birthday" or ''. */
export function purposeSuffix(d: PurposeFields): string {
  const who = beneficiaryLabel(d);
  const reason = reasonLabel(d);
  return `${who ? ` — for ${who}` : ''}${reason ? ` · ${reason}` : ''}`;
}

/** "<Sponsor> — for <In the name of> (<Relation>) · <Reason>". */
export function donorWithPurpose(sponsorName: string, d: PurposeFields): string {
  return `${sponsorName}${purposeSuffix(d)}`;
}

/** Values for the {{in_name_of}} and {{reason}} template variables. */
export function purposeValues(d: PurposeFields): { in_name_of: string; relation: string; reason: string } {
  const rel = (d.beneficiary_relation || '').trim();
  return { in_name_of: (d.in_name_of || '').trim(), relation: rel === 'Self' ? '' : rel, reason: reasonLabel(d) };
}

/** Quick-pick names for "In the name of": saved family members and occasion people, de-duplicated, sponsor excluded. */
export function inNameOfOptions(sponsorName: string, names: (string | null | undefined)[]): string[] {
  const seen = new Set<string>([sponsorName.trim().toLowerCase()]);
  const out: string[] = [];
  for (const n of names) {
    const v = (n || '').trim();
    if (!v || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    out.push(v);
  }
  return out;
}

// ---------------------------------------------------------------- beneficiary + occasion suggestion

export interface BeneficiaryOption {
  /** family_members.id / monthly_family_members.id; null for the sponsor themself. */
  memberId: string | null;
  name: string;
  relation: string;
}

export interface OccasionCandidate {
  memberId: string | null;
  name: string;
  relation: string;
  reason: DonationReason;
  /** This year's / next date of the occasion (YYYY-MM-DD). */
  date: string;
  occasionId?: string | null;
}

/** The reason for a saved occasion type ("Birthday", "Wedding Anniversary", "Death Anniversary", …). */
export function reasonForOccasionType(type: string | null | undefined): DonationReason {
  const t = (type || '').toLowerCase();
  if (t.includes('birthday')) return 'Birthday';
  if (t.includes('wedding') || t === 'anniversary') return 'Wedding Anniversary';
  if (t.includes('death') || t.includes('memorial') || t.includes('remembrance') || t.includes('thithi')) return 'Memorial / Death Anniversary';
  return 'Other';
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);

/**
 * The saved occasion nearest to today (from a week ago to two weeks ahead),
 * for the chosen beneficiary when one is picked — suggested first in the form.
 */
export function suggestOccasion(candidates: OccasionCandidate[], today: string, memberId?: string | null | 'any'): OccasionCandidate | null {
  const pool = candidates
    .filter((c) => memberId === undefined || memberId === 'any' || c.memberId === memberId)
    .filter((c) => { const d = dayDiff(c.date, today); return d >= -7 && d <= 14; })
    .sort((a, b) => Math.abs(dayDiff(a.date, today)) - Math.abs(dayDiff(b.date, today)));
  return pool[0] || null;
}

/** The birthday this year (or next, once passed by more than a week) for a date of birth. */
export function birthdayNear(dob: string, today: string): string {
  const y = Number(today.slice(0, 4));
  const md = dob.slice(5, 10) === '02-29' ? '02-28' : dob.slice(5, 10);
  const thisYear = `${y}-${md}`;
  return dayDiff(thisYear, today) < -7 ? `${y + 1}-${md}` : thisYear;
}

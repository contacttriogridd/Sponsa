/**
 * Who a donation is for ("In the name of") and why ("Reason / Occasion").
 * Pure, so the list, details, receipts and the acknowledgment all show the
 * same text: "Ravi — for Amma (Memorial / Death Anniversary)".
 */

export const DONATION_REASONS = [
  'Birthday',
  'Wedding Anniversary',
  'Memorial / Death Anniversary',
  'Amavasai',
  'Pournami',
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
  Thanksgiving: { ta: 'நன்றி செலுத்துதல்', icon: '🙏' },
  'General Donation': { ta: 'பொது நன்கொடை', icon: '💝' },
  Other: { ta: 'பிற', icon: '✨' },
};

export interface PurposeFields {
  in_name_of?: string | null;
  reason?: string | null;
  reason_detail?: string | null;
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

/** " — for Amma (Birthday)", " — for Amma", " (Birthday)" or ''. */
export function purposeSuffix(d: PurposeFields): string {
  const name = (d.in_name_of || '').trim();
  const reason = reasonLabel(d);
  if (name && reason) return ` — for ${name} (${reason})`;
  if (name) return ` — for ${name}`;
  if (reason) return ` (${reason})`;
  return '';
}

/** "<Sponsor name> — for <In the name of> (<Reason>)". */
export function donorWithPurpose(sponsorName: string, d: PurposeFields): string {
  return `${sponsorName}${purposeSuffix(d)}`;
}

/** Values for the {{in_name_of}} and {{reason}} template variables. */
export function purposeValues(d: PurposeFields): { in_name_of: string; reason: string } {
  return { in_name_of: (d.in_name_of || '').trim(), reason: reasonLabel(d) };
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

import { dropMissingAmounts } from '@/lib/amount';
import { formatOrganizationName, type OrganizationNames } from '@/lib/organization';

/** Sign-off every template ends with; new templates start with it. */
export const ORGANIZATION_SIGN_OFF = 'With gratitude,\n{{organization_name}}';

export type TemplateData = Record<string, string | null | undefined>;

/**
 * Fills in a template's {{variables}}. This is the one place variables are
 * replaced, so previews, WhatsApp messages and reminders all read the same.
 * {{organization_name}} (English and Tamil on two lines), {{organization_name_english}}
 * and {{organization_name_tamil}} always come from the organization settings; any other
 * variable without a value is left as-is (e.g. "{{sponsor_name}}" in a preview).
 */
export function renderTemplate(
  template: string | { body: string },
  data: TemplateData,
  organization: OrganizationNames
): string {
  const body = typeof template === 'string' ? template : template.body;
  const values: TemplateData = {
    ...data,
    organization_name: formatOrganizationName(organization),
    organization_name_english: organization.org_name_en,
    organization_name_tamil: organization.org_name_ta,
  };
  // An amount given as empty (not set) drops its sentence; one not given at all stays as {{…}} (previews).
  const emptyAmounts = ['amount', 'monthly_amount'].filter((k) => k in data);
  return dropMissingAmounts(body, values, emptyAmounts)
    .replace(/\r\n?/g, '\n')
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (match, key: string) => values[key] ?? match);
}

/** True when the last line of the body mentions {{organization_name}}. */
export function hasOrganizationSignOff(body: string): boolean {
  const lines = body.trimEnd().split(/\r?\n/);
  return /\{\{\s*organization_name\s*\}\}/.test(lines[lines.length - 1] || '');
}

/** Sample values for the template editor's preview (Settings → Message Templates). */
export const SAMPLE_TEMPLATE_VALUES: Record<string, string> = {
  sponsor_name: 'Udhaya Kumar', person_name: 'Magizh', in_name_of: 'Magizh', relation: 'Daughter', relation_en: 'Daughter', relation_ta: 'மகள்',
  reason: 'Birthday', occasion: 'Birthday', occasion_date: '12 Dec 2026', date: '12 Dec 2026', event_date: '12 Dec 2026',
  amount: '₹1,500', monthly_amount: '₹1,000', month_name: 'December 2026', days_left: '3',
  star_name: 'Rohini', star_tamil: 'ரோகிணி', star_english: 'Rohini', raasi_name: 'Rishabam', star_date: '14 Dec 2026', star_day_date: '14 Dec 2026', star_day_weekday: 'Monday',
  donation_date: '10 Dec 2026', payment_mode: 'UPI', receipt_no: 'VP-0042', recorded_by: 'Staff',
  family_head_name: 'Udhaya Kumar', member_name: 'Magizh', reason_label: "Daughter's Birthday", reason_message: '',
};

/** Puts `text` at the cursor (or replaces the selection); returns the new value and where the cursor goes. */
export function insertAt(value: string, start: number, end: number, text: string): { value: string; cursor: number } {
  const a = Math.max(0, Math.min(start, value.length));
  const b = Math.max(a, Math.min(end, value.length));
  return { value: value.slice(0, a) + text + value.slice(b), cursor: a + text.length };
}

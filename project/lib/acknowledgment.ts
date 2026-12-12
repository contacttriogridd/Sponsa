/**
 * Acknowledgment to the admin (Udhaya Sir) for every donation received.
 * Pure, so it can be tested; sending lives in components/shared/AcknowledgmentButton.
 */

import { categoryOf } from '@/lib/donations';
import { formatDateLabel } from '@/lib/messaging';
import { normalizePhone, whatsappNumber } from '@/lib/phone';
import { purposeValues } from '@/lib/donation-purpose';

export interface AckRecipient {
  name: string;
  whatsapp: string;
  email: string;
}

export const DEFAULT_ACK_RECIPIENT: AckRecipient = { name: 'Udhaya Sir', whatsapp: '919629522777', email: '' };

/** From organization_settings; falls back to the admin number, then Udhaya Sir's. */
export function ackRecipientFrom(row: Record<string, unknown> | null | undefined): AckRecipient {
  const number = (row?.ack_whatsapp as string) || (row?.admin_whatsapp_number as string) || DEFAULT_ACK_RECIPIENT.whatsapp;
  return {
    name: (row?.ack_name as string) || (row?.admin_name as string) || DEFAULT_ACK_RECIPIENT.name,
    whatsapp: normalizePhone(number)?.waDigits || number,
    email: (row?.ack_email as string) || '',
  };
}

/**
 * {{in_name_of}}, {{relation}} and {{reason}} come from the donation's
 * "In the name of" and "Reason / Occasion"; {{occasion_date}} from the
 * sponsored day. Parts with nothing to show are dropped. A donation with no
 * beneficiary and no reason reads as before: "from Ravi (Birthday) on …".
 */
export const ACK_TEMPLATE =
  'Donation received: ₹{{amount}} from {{sponsor_name}} — for {{in_name_of}} ({{relation}}) · {{reason_label}} on {{donation_date}} via {{payment_mode}}. Receipt No: {{receipt_no}}. Recorded by {{recorded_by}}.';
const ACK_TEMPLATE_PLAIN =
  'Donation received: ₹{{amount}} from {{sponsor_name}} ({{sponsor_category}}) on {{donation_date}} via {{payment_mode}}. Receipt No: {{receipt_no}}. Recorded by {{recorded_by}}.';

interface AckDonation {
  amount: number | string | null;
  donation_date: string;
  payment_method?: string | null;
  receipt_number?: string | null;
  sponsor_category?: string | null;
  sponsor_type?: string | null;
  monthly_sponsor_id?: string | null;
  type?: string | null;
  in_name_of?: string | null;
  reason?: string | null;
  reason_detail?: string | null;
  beneficiary_relation?: string | null;
  occasion_date?: string | null;
}

/** "Donation received: ₹5,000 from Ravi — for Amma (Birthday) on 21 Nov 2026 via UPI. Receipt No: VPT-2026-00012. Recorded by Priya." */
export function buildAckMessage(d: AckDonation, sponsorName: string, recordedBy: string): string {
  const amount = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(Number(d.amount) || 0);
  const values: Record<string, string> = {
    amount,
    sponsor_name: sponsorName.trim() || 'Anonymous',
    sponsor_category: categoryOf(d),
    donation_date: formatDateLabel(d.donation_date),
    payment_mode: d.payment_method || 'Not recorded',
    receipt_no: d.receipt_number || '—',
    recorded_by: recordedBy.trim() || 'VP TRUST',
  };
  const purpose = purposeValues(d);
  values.in_name_of = purpose.in_name_of;
  values.relation = purpose.relation;
  values.reason = purpose.reason;
  values.reason_label = purpose.reason_label;
  values.member_name = purpose.member_name;
  values.family_head_name = values.sponsor_name;
  values.occasion_date = d.occasion_date ? formatDateLabel(d.occasion_date) : '';
  let template = ACK_TEMPLATE;
  if (!values.in_name_of && !values.reason_label) template = ACK_TEMPLATE_PLAIN;
  else {
    if (!values.in_name_of) template = template.replace(' — for {{in_name_of}} ({{relation}})', '');
    else if (!values.relation) template = template.replace(' ({{relation}})', '');
    if (!values.reason_label) template = template.replace(' · {{reason_label}}', ` · ${values.sponsor_category}`);
  }
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k: string) => values[k] ?? '');
}

export const ACK_STATUS_LABELS: Record<string, string> = { sent: 'Sent', failed: 'Failed', pending: 'Pending' };

/**
 * More people who get every acknowledgment besides the main recipient
 * (Settings → Acknowledgment recipients; migration 00037). Valid WhatsApp
 * numbers only; the main recipient's number is not repeated.
 */
export function ackExtraRecipientsFrom(row: Record<string, unknown> | null | undefined): AckRecipient[] {
  const list = Array.isArray(row?.ack_extra_recipients) ? (row!.ack_extra_recipients as Record<string, unknown>[]) : [];
  const main = whatsappNumber(ackRecipientFrom(row).whatsapp);
  const seen = new Set<string>(main ? [main] : []);
  const out: AckRecipient[] = [];
  for (const x of list) {
    const number = whatsappNumber(String(x?.whatsapp ?? ''));
    if (!number || seen.has(number)) continue;
    seen.add(number);
    out.push({ name: String(x?.name ?? '').trim() || `+${number}`, whatsapp: number, email: '' });
  }
  return out;
}

/**
 * Acknowledgment to the admin (Udhaya Sir) for every donation received.
 * Pure, so it can be tested; sending lives in components/shared/AcknowledgmentButton.
 */

import { categoryOf } from '@/lib/donations';
import { formatDateLabel } from '@/lib/messaging';
import { normalizePhone } from '@/lib/phone';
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
 * {{in_name_of}} and {{reason}} come from the donation's "In the name of" and
 * "Reason / Occasion". With no name, " — for {{in_name_of}}" is dropped; with
 * no reason, the category is shown in its place (as before).
 */
export const ACK_TEMPLATE =
  'Donation received: ₹{{amount}} from {{sponsor_name}} — for {{in_name_of}} ({{reason}}) on {{donation_date}} via {{payment_mode}}. Receipt No: {{receipt_no}}. Recorded by {{recorded_by}}.';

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
  values.reason = purpose.reason || values.sponsor_category;
  const template = values.in_name_of ? ACK_TEMPLATE : ACK_TEMPLATE.replace(/\s*—\s*for\s*\{\{\s*in_name_of\s*\}\}/, '');
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k: string) => values[k] ?? '');
}

export const ACK_STATUS_LABELS: Record<string, string> = { sent: 'Sent', failed: 'Failed', pending: 'Pending' };

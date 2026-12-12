/**
 * What a reminder sends and what "Record donation" fills in — shared by the
 * dashboard's Reminders Due panel and the day cards. Pure.
 */

import { buildRequestMessage, type RequestSponsor } from '@/lib/monthly-request';
import type { RequestContext } from '@/lib/monthly-requests-store';
import { BOTH_DIVIDER } from '@/lib/thank-you';
import { eventOrganizationName } from '@/lib/event-wishes';
import { OBSERVANCE_META, type ObservanceKey } from '@/lib/observances';
import { REASON_META, reasonForOccasionType } from '@/lib/donation-purpose';
import { reasonForOccasion } from '@/lib/donation-masters';
import { occasionReminderMessage, type DueContact, type DueReminderRow } from '@/lib/reminders-due';
import type { DonationCategory } from '@/lib/donations';
import type { DonationPreset } from '@/components/shared/RecordDonationDialog';

type Ctx = Pick<RequestContext, 'templates' | 'org' | 'pay' | 'defaultLanguage'>;
type Contact = DueContact & { monthly_sponsor?: Record<string, unknown> };

/** "Amavasai · அமாவாசை", "Birthday · பிறந்தநாள்", "Monthly Sponsorship". */
export function reasonTitle(row: Pick<DueReminderRow, 'reason_key' | 'reason_label' | 'occasion_id'>): { en: string; ta: string; icon: string } {
  if (row.reason_key === 'fixed_day') return { en: 'Monthly Sponsorship', ta: 'மாதாந்திர நன்கொடை', icon: '🗓️' };
  const obs = OBSERVANCE_META[row.reason_key as ObservanceKey];
  if (obs && !row.occasion_id) return { en: obs.short, ta: obs.ta, icon: obs.icon };
  const reason = reasonForOccasionType(row.reason_label || row.reason_key);
  const meta = REASON_META[reason];
  return { en: row.reason_label || reason, ta: reason === 'Other' ? '' : meta.ta, icon: row.reason_key === 'star_birthday' ? '⭐' : meta.icon };
}

/** The reminder message, in the default language (Settings). */
export function reminderMessage(row: DueReminderRow, contact: Contact, ctx: Ctx): string {
  if (row.reason_key === 'fixed_day' && contact.kind === 'monthly' && contact.monthly_sponsor) {
    return buildRequestMessage(ctx.templates, contact.monthly_sponsor as unknown as RequestSponsor, `${row.due_date.slice(0, 7)}-01`, ctx.defaultLanguage, ctx.org, ctx.pay);
  }
  const org = eventOrganizationName(ctx.org);
  const t = reasonTitle(row);
  const one = (l: 'ta' | 'en') => occasionReminderMessage(row, contact.name, org, l, t.ta || undefined);
  return ctx.defaultLanguage === 'both' ? [one('ta'), BOTH_DIVIDER, one('en')].join('\n\n') : one(ctx.defaultLanguage);
}

function categoryFor(row: DueReminderRow, contact: Contact): DonationCategory {
  if (row.reason_key === 'star_birthday') return 'Star Birthday';
  if (row.occasion_id) {
    const r = reasonForOccasionType(row.reason_label || row.reason_key);
    return r === 'Birthday' ? 'Birthday' : r === 'Wedding Anniversary' ? 'Wedding Anniversary' : r === 'Memorial / Death Anniversary' ? 'Memorial (Thithi)' : 'Other';
  }
  return contact.kind === 'monthly' ? 'Monthly' : 'General';
}

function reasonFor(row: DueReminderRow): string {
  if (row.reason_key === 'fixed_day') return 'Monthly Sponsorship';
  if (row.reason_key === 'amavasai') return 'Amavasai';
  if (row.reason_key === 'pournami') return 'Pournami';
  if (row.occasion_id) return reasonForOccasionType(row.reason_label || row.reason_key);
  return 'Other';
}

/** The Donation Reason (migration 00038) a reminder is for. */
export function reasonIdForReminder(row: Pick<DueReminderRow, 'reason_key' | 'reason_label' | 'occasion_id'>): string {
  if (row.reason_key === 'fixed_day') return 'monthly_sponsorship';
  if (row.reason_key === 'amavasai' || row.reason_key === 'pournami') return row.reason_key;
  if (row.occasion_id || row.reason_key === 'birthday') {
    const k = reasonForOccasion(row.reason_key === 'birthday' ? 'birthday' : row.reason_label || row.reason_key);
    return k === 'other' ? reasonForOccasion(row.reason_key) === 'other' ? 'general_donation' : reasonForOccasion(row.reason_key) : k;
  }
  const special = `${row.reason_key} ${row.reason_label || ''}`.toLowerCase();
  return /vallalar|poosam|jayanthi|jothi/.test(special) ? 'vallalar_special_day' : 'general_donation';
}

/** Record Donation from a reminder: sponsor, beneficiary, reason and date filled in; the reminder becomes "Received". */
export function donationPresetFor(row: DueReminderRow, contact: Contact): DonationPreset {
  const forOther = !!row.beneficiary_name && row.beneficiary_name.trim().toLowerCase() !== contact.name.trim().toLowerCase() && row.beneficiary_relation !== 'Self';
  return {
    sponsorType: contact.kind,
    sponsorId: contact.id,
    sponsorName: contact.name,
    category: categoryFor(row, contact),
    occasionDate: row.due_date,
    occasionId: row.occasion_id || undefined,
    occasionName: row.occasion_id ? row.reason_label || undefined : undefined,
    inNameOf: forOther ? row.beneficiary_name! : undefined,
    beneficiaryMemberId: forOther ? row.beneficiary_member_id || null : null,
    beneficiaryRelation: forOther ? row.beneficiary_relation || undefined : 'Self',
    reason: reasonFor(row),
    reasonId: reasonIdForReminder(row),
    familyMemberIds: forOther && row.beneficiary_member_id ? [row.beneficiary_member_id] : undefined,
    reminderId: row.id,
  };
}

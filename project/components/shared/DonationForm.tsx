'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Save, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DatePicker } from './DatePicker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/lib/supabase/client';
import type { Donation } from '@/lib/types';
import { DONATION_TYPES, FOOD_TYPES, formatCurrency, normalizeDonationType } from '@/lib/constants';
import { CATEGORY_META, DONATION_CATEGORIES, PAYMENT_MODES, categoryOf, type DonationCategory } from '@/lib/donations';
import { notifyDrawerDataChanged } from '@/lib/drawer-store';
import { autoAcknowledge } from '@/components/shared/AcknowledgmentButton';
import { useAuth } from '@/lib/auth-context';
import { donorWithPurpose } from '@/lib/donation-purpose';
import {
  beneficiaryFields, categoryForReason, dayMonth, mostUsedReasons, reasonIdFor, reasonMeta, smartReasonLabel, suggestReason,
  type BeneficiaryType, type ReasonRow,
} from '@/lib/donation-masters';
import { useDonationMasters } from '@/lib/donation-masters-store';
import { FamilyMembersPanel, useFamilyData, type BeneficiaryChoice } from '@/components/shared/FamilyMembersPanel';
import { ReasonPicker } from '@/components/shared/ReasonPicker';
import { Switch } from '@/components/ui/switch';

// food_quantity / food_description columns hold the item details for every donation type.
const QUANTITY_HINTS: Record<string, string> = {
  Food: 'e.g. 100 meals',
  Clothes: 'e.g. 50 sets',
  Education: 'e.g. 5 students',
  Groceries: 'e.g. 20 kits',
  'Books & Stationery': 'e.g. 30 kits',
  Money: 'e.g. 1 payment',
};

const DESCRIPTION_HINTS: Record<string, string> = {
  Food: 'e.g. South Indian thali for 100 people',
  Clothes: 'e.g. School uniforms and winter wear',
  Education: 'e.g. School fees for 5 children',
  Medical: 'e.g. Medicines and health check-up camp',
  Groceries: 'e.g. Monthly ration kits',
  'Books & Stationery': 'e.g. Notebooks, pens and bags',
  Money: 'e.g. General fund contribution',
};

interface DonationFormProps {
  /** Empty for a walk-in donation. */
  sponsorId: string;
  /** 'monthly' when sponsorId is a monthly sponsor; 'walkin' for a donor with no sponsor record. */
  sponsorType?: 'regular' | 'monthly' | 'walkin';
  sponsorName?: string;
  /** Pre-filled category and sponsored day, e.g. when recorded from a sponsor's occasion. */
  defaultCategory?: DonationCategory;
  occasionDate?: string;
  sponsorshipRequestId?: string;
  occasionId?: string;
  occasionName?: string;
  /** From a reminder: who it is for and why; the reminder becomes "Donation Received". */
  inNameOf?: string;
  beneficiaryMemberId?: string | null;
  beneficiaryRelation?: string;
  reason?: string;
  reminderId?: string;
  /** Migration 00038: members it is for and the Donation Reason key (e.g. from a member's profile or a reminder). */
  familyMemberIds?: string[];
  reasonId?: string;
  /** Family head search (Record Donation): shown in the left column, the members panel on the right. */
  headSlot?: ReactNode;
  donation?: Donation;
  onSaved: (donation: Donation) => void;
  onCancel: () => void;
}

export function DonationForm({
  sponsorId, sponsorType = 'regular', sponsorName, sponsorshipRequestId, occasionId, occasionName,
  defaultCategory, occasionDate, donation, onSaved, onCancel,
  inNameOf, beneficiaryMemberId, beneficiaryRelation, reason: presetReason, reminderId, familyMemberIds, reasonId, headSlot,
}: DonationFormProps) {
  const { appUser } = useAuth();
  const isEdit = !!donation;
  const today = new Date().toISOString().split('T')[0];
  const masters = useDonationMasters();
  const family = useFamilyData(sponsorId, sponsorType, sponsorName || 'Sponsor');
  const [choice, setChoice] = useState<BeneficiaryChoice>(() => initialChoice(donation, { inNameOf, beneficiaryMemberId, beneficiaryRelation, familyMemberIds }));
  const presetKey = reasonId || (presetReason ? reasonIdFor({ reason: presetReason }) : '');
  const [reasonKey, setReasonKey] = useState(donation ? reasonIdFor(donation) : presetKey || (sponsorType === 'monthly' ? 'monthly_sponsorship' : defaultCategory ? reasonIdFor({ sponsor_category: defaultCategory }) : ''));
  const [suggested, setSuggested] = useState(false);
  const [linkedOccasionId, setLinkedOccasionId] = useState<string | null>(donation?.occasion_id ?? occasionId ?? null);
  const [categoryTouched, setCategoryTouched] = useState(isEdit || !!defaultCategory);
  const [recent, setRecent] = useState<{ reason_id?: string | null }[]>([]);

  const [form, setForm] = useState({
    donation_date: donation?.donation_date || new Date().toISOString().split('T')[0],
    type: normalizeDonationType(donation?.type),
    amount: donation?.amount?.toString() || '',
    food_type: donation?.food_type || '',
    food_quantity: donation?.food_quantity || '',
    people_helped: donation?.people_helped?.toString() || '',
    location: donation?.location || '',
    food_description: donation?.food_description || '',
    payment_method: donation?.payment_method || '',
    transaction_id: donation?.transaction_id || '',
    receipt_number: donation?.receipt_number || '',
    notes: donation?.notes || '',
    occasion_name: donation?.occasion_name || occasionName || '',
    status: donation?.status || 'completed',
    sponsor_category: (donation ? categoryOf(donation) : defaultCategory || (sponsorType === 'monthly' ? 'Monthly' : 'General')) as DonationCategory,
    occasion_date: donation?.occasion_date || occasionDate || (donation ? '' : today),
    walkin_name: donation?.sponsor_type === 'walkin' ? donation.sponsor_name || '' : '',
    reason_detail: donation?.reason_detail || '',
    received: donation ? donation.received !== false : true,
    received_date: donation?.received_date || donation?.donation_date || new Date().toISOString().split('T')[0],
  });
  const [reasonTouched, setReasonTouched] = useState(isEdit || !!presetKey || !!reminderId);

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key: string, value: string | boolean | null) => setForm((f) => ({ ...f, [key]: value }));

  // Quick-pick chips: the reasons used most in recent donations.
  useEffect(() => {
    supabase.from('donations').select('reason_id').order('created_at', { ascending: false }).limit(300)
      .then(({ data, error: e }) => { if (!e && data) setRecent(data as { reason_id: string | null }[]); });
  }, []);
  const chips: ReasonRow[] = useMemo(() => mostUsedReasons(recent, 6), [recent, masters.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedMembers = family.members.filter((m) => choice.type === 'family_member' && choice.memberIds.includes(m.id));
  const selectedRelations = choice.type === 'family_member' ? selectedMembers.map((m) => m.relation)
    : choice.type === 'other_name' ? [choice.otherRelation] : [];

  // Suggestion: a saved occasion of the chosen people within ±N days pre-selects the reason and date.
  const suggestion = useMemo(() => {
    if (isEdit || reminderId) return null;
    const ids = choice.type === 'self' ? ['self'] : choice.type === 'family_member' ? choice.memberIds
      : choice.type === 'whole_family' ? ['self', ...family.members.map((m) => m.id)] : [];
    return suggestReason(family.occasions, family.today, ids, masters.windowDays);
  }, [isEdit, reminderId, choice, family.occasions, family.members, family.today, masters.windowDays]);
  useEffect(() => {
    if (reasonTouched) return;
    if (suggestion) {
      setReasonKey(suggestion.reasonKey);
      setSuggested(true);
      setLinkedOccasionId(suggestion.occasionId || occasionId || null);
      setForm((f) => ({ ...f, occasion_date: suggestion.date }));
    } else if (suggested) {
      setSuggested(false);
      setLinkedOccasionId(occasionId || null);
    }
  }, [suggestion, reasonTouched]); // eslint-disable-line react-hooks/exhaustive-deps

  // The category follows the reason until it is picked by hand.
  useEffect(() => {
    if (!categoryTouched && reasonKey) setForm((f) => ({ ...f, sponsor_category: sponsorType === 'monthly' && reasonKey === 'monthly_sponsorship' ? 'Monthly' : categoryForReason(reasonKey) }));
  }, [reasonKey, categoryTouched, sponsorType]);

  function pickReason(key: string) { setReasonTouched(true); setSuggested(false); setReasonKey(key); }
  const purpose = { ...beneficiaryFields(choice.type, selectedMembers, choice.otherName, choice.otherRelation), reason_id: reasonKey, reason_detail: form.reason_detail };
  const isFood = form.type === 'Food';
  const isMoney = form.type === 'Money';

  async function handleSubmit() {
    if (isMoney && (!form.amount || isNaN(Number(form.amount)))) { setError('Valid amount is required.'); return; }
    if (form.amount && isNaN(Number(form.amount))) { setError('Enter a valid value.'); return; }
    const walkin = sponsorType === 'walkin';
    if (walkin && !form.walkin_name.trim()) { setError("Enter the donor's name (or \"Anonymous\")."); return; }
    if (!walkin && !sponsorId) { setError('Choose the family head first.'); return; }
    if (choice.type === 'family_member' && !selectedMembers.length) { setError('Tick at least one family member (or Self).'); return; }
    if (choice.type === 'other_name' && !choice.otherName.trim()) { setError('Enter the name the donation is for.'); return; }
    if (!reasonKey) { setError('Choose the reason for the donation.'); return; }
    if (reasonMeta(reasonKey)?.needs_note && !form.reason_detail.trim()) { setError('Reason is "Other": please say what the reason is.'); return; }
    setBusy(true); setError('');

    const monthly = sponsorType === 'monthly';
    const payload = {
      // A monthly sponsor's donation links to monthly_sponsors instead; a walk-in keeps just the name.
      sponsor_id: monthly || walkin ? null : sponsorId,
      ...(monthly ? { sponsor_type: 'monthly', monthly_sponsor_id: sponsorId } : {}),
      ...(walkin ? { sponsor_type: 'walkin', sponsor_name: form.walkin_name.trim() } : {}),
      sponsor_category: form.sponsor_category,
      occasion_date: form.occasion_date || null,
      sponsorship_request_id: sponsorshipRequestId || null,
      occasion_id: linkedOccasionId || null,
      occasion_name: form.occasion_name || null,
      // Who it is for: in_name_of / beneficiary_relation keep every list and message working.
      ...(walkin ? {} : beneficiaryFields(choice.type, selectedMembers, choice.otherName, choice.otherRelation)),
      reason_id: reasonKey || null,
      received: form.received,
      received_date: form.received ? form.received_date || form.donation_date : null,
      ...(reminderId ? { reminder_id: reminderId } : {}),
      reason: reasonMeta(reasonKey)?.name_en || null,
      reason_detail: form.reason_detail.trim() || null,
      donation_date: form.donation_date,
      type: form.type || null,
      amount: Number(form.amount) || 0,
      food_type: isFood ? form.food_type || null : null,
      food_quantity: form.food_quantity || null,
      people_helped: Number(form.people_helped) || 0,
      location: form.location || null,
      food_description: form.food_description || null,
      payment_method: form.payment_method || null,
      transaction_id: form.transaction_id || null,
      receipt_number: form.receipt_number || null,
      notes: form.notes || null,
      status: form.status,
      created_by: appUser?.id || null,
    };

    // Editing keeps who the donation belongs to; created_by stays the original recorder.
    const { created_by: _createdBy, ...editPayload } = payload;
    // A new donation starts with the acknowledgment to the admin pending.
    const editRow = isEdit ? { ...editPayload, sponsor_id: donation!.sponsor_id, sponsor_type: donation!.sponsor_type || 'regular', monthly_sponsor_id: donation!.monthly_sponsor_id ?? null, ...(donation!.sponsor_type === 'walkin' ? { sponsor_name: form.walkin_name.trim() } : {}) } : { ...payload, acknowledgment_status: 'pending' };
    const save = async (row: Record<string, unknown>) => (isEdit
      ? supabase.from('donations').update(row).eq('id', donation!.id).select().single()
      : supabase.from('donations').insert(row).select().single());
    const { data, error: err } = await save(editRow);
    if ((err?.code === 'PGRST204' || err?.code === '23503') && /(beneficiary_type|family_member_ids|other_beneficiary_name|reason_id|donation_reasons)/.test(err.message)) {
      setBusy(false);
      setError('Family members and reasons need database migration 00038. Run it in the Supabase SQL Editor, then try again.');
      return;
    }
    if (err?.code === 'PGRST204' && /'(beneficiary_member_id|beneficiary_relation|received|received_date|reminder_id)'/.test(err.message)) {
      setBusy(false);
      setError('The family member and received fields need database migration 00035. Run it in the Supabase SQL Editor, then try again.');
      return;
    }
    if (err?.code === 'PGRST204' && /'(in_name_of|reason|reason_detail)'/.test(err.message)) {
      setBusy(false);
      setError('"In the name of" and "Reason" need database migration 00033. Run it in the Supabase SQL Editor, then try again.');
      return;
    }
    if (err?.code === 'PGRST204' && /'(sponsor_category|occasion_date|sponsor_name)'/.test(err.message)) {
      setBusy(false);
      setError('Recording donations needs database migration 00027. Run it in the Supabase SQL Editor, then try again.');
      return;
    }
    setBusy(false);
    if (err) { setError('Unable to save donation. Please try again.'); return; }
    // Every list and total re-reads the donations table.
    notifyDrawerDataChanged();

    if (isEdit) {
      // Marked received now: the acknowledgment to Udhaya Sir goes (automatic mode).
      const saved = data as Donation;
      if (form.received && donation!.received === false && saved.acknowledgment_status !== 'sent') {
        autoAcknowledge(saved, walkin ? form.walkin_name : sponsorName || '').then((r) => r && notifyDrawerDataChanged());
      }
      onSaved(saved);
    } else {
      const newDonation = data as Donation;
      // Automatic mode: the acknowledgment goes to Udhaya Sir now (in the background) — once the amount is received.
      if (form.received) autoAcknowledge(newDonation, walkin ? form.walkin_name : sponsorName || '').then((r) => r && notifyDrawerDataChanged());

      if (monthly || walkin) { onSaved(newDonation); return; }

      // Sponsor totals are recalculated from donations by the database; only the contact date is set here.
      await supabase.from('sponsors').update({ last_contact_date: form.donation_date }).eq('id', sponsorId);

      // A linked sponsorship request is marked Paid by the database (migration 00028).

      // Log interaction
      await supabase.from('interactions').insert({
        sponsor_id: sponsorId,
        type: 'other',
        summary: `${form.type} donation recorded${Number(form.amount) ? `: ${formatCurrency(Number(form.amount))}` : ''}`,
        details: `${[isFood ? form.food_type : '', form.food_quantity, form.food_description].filter(Boolean).join(' · ') || form.type} for ${form.people_helped || 0} people. ${form.occasion_name ? `Occasion: ${form.occasion_name}` : ''}`,
        interaction_date: new Date().toISOString(),
        conducted_by: appUser?.id || null,
      });

      onSaved(newDonation);
    }
  }

  return (
    <div className="space-y-4">
      {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
      {sponsorType === 'walkin' && (
        <div className="space-y-1.5">
          <Label htmlFor="walkin-name">Donor name <span className="text-destructive">*</span></Label>
          <Input id="walkin-name" value={form.walkin_name} onChange={(e) => set('walkin_name', e.target.value)} placeholder='Name, or "Anonymous"' />
        </div>
      )}
      {sponsorType !== 'walkin' && (
        <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
          <div className="space-y-3 min-w-0">
            {headSlot}
            {sponsorName && (
              <div className="p-3 rounded-lg bg-muted text-sm break-words">
                <span className="text-muted-foreground">Family head: </span>
                <span className="font-medium">{donorWithPurpose(sponsorName, purpose)}</span>
                {form.occasion_date && <span className="text-muted-foreground"> · {dayMonth(form.occasion_date)}</span>}
                {Number(form.amount) > 0 && <span className="text-muted-foreground"> · {formatCurrency(Number(form.amount))}</span>}
                {form.occasion_name && <><span className="text-muted-foreground"> · Occasion: </span><span className="font-medium">{form.occasion_name}</span></>}
              </div>
            )}
            {sponsorId && (
              <ReasonPicker
                value={reasonKey}
                note={form.reason_detail}
                onChange={pickReason}
                onNote={(v) => set('reason_detail', v)}
                relations={selectedRelations}
                chips={chips}
                suggested={suggested}
                suggestionText={suggested && suggestion ? `From ${suggestion.name}'s saved ${smartReasonLabel(suggestion.reasonKey).en.toLowerCase()} on ${dayMonth(suggestion.date)}. Change it if this donation is for something else.` : undefined}
              />
            )}
          </div>
          <div className="min-w-0">
            {sponsorId ? (
              <FamilyMembersPanel
                sponsorId={sponsorId}
                sponsorType={sponsorType === 'monthly' ? 'monthly' : 'regular'}
                headName={sponsorName || 'Sponsor'}
                members={family.members}
                occasions={family.occasions}
                today={family.today}
                loading={family.loading}
                value={choice}
                onChange={setChoice}
                onMemberAdded={(m) => { family.reload(); setChoice((c) => ({ ...c, type: 'family_member', memberIds: [...(c.type === 'family_member' ? c.memberIds : []), m.id] })); }}
              />
            ) : (
              <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground text-center">
                Choose the family head to see their family members.
              </div>
            )}
          </div>
        </div>
      )}
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="space-y-1.5 sm:col-span-2">
          <Label>Donation Type</Label>
          <div className="flex flex-wrap gap-2">
            {DONATION_TYPES.map((t) => (
              <Button
                key={t}
                type="button"
                size="sm"
                variant={form.type === t ? 'default' : 'outline'}
                onClick={() => set('type', t)}
              >
                {t}
              </Button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label>Category <span className="text-destructive">*</span></Label>
          <Select value={form.sponsor_category} onValueChange={(v) => { setCategoryTouched(true); set('sponsor_category', v); }}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {DONATION_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{CATEGORY_META[c].icon} {c} · {CATEGORY_META[c].ta}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {sponsorType === 'walkin' && (
          <div className="space-y-1.5 sm:col-span-2">
            <ReasonPicker value={reasonKey} note={form.reason_detail} onChange={pickReason} onNote={(v) => set('reason_detail', v)} relations={[]} chips={chips} />
          </div>
        )}
        <div className="space-y-1.5 sm:col-span-2 rounded-lg border border-border p-3">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="received">Amount received · தொகை பெறப்பட்டது</Label>
            <Switch id="received" checked={form.received} onCheckedChange={(v) => set('received', v)} />
          </div>
          {form.received ? (
            <div className="pt-2 max-w-xs space-y-1.5">
              <Label className="text-xs text-muted-foreground">Received on</Label>
              <DatePicker value={form.received_date} onChange={(v) => set('received_date', v)} />
            </div>
          ) : (
            <p className="text-xs text-muted-foreground pt-1">Pledged, not received yet. The acknowledgment to Udhaya Sir goes when it is marked received.</p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label>Donation Date</Label>
          <DatePicker value={form.donation_date} onChange={(v) => set('donation_date', v)} />
        </div>
        <div className="space-y-1.5">
          <Label>
            {isMoney ? <>Amount (₹) <span className="text-destructive">*</span></> : 'Estimated Value (₹)'}
          </Label>
          <Input type="number" value={form.amount} onChange={(e) => set('amount', e.target.value)} placeholder={isMoney ? '15000' : 'Optional'} />
        </div>
        <div className="space-y-1.5">
          <Label>Occasion date · நாள்</Label>
          <DatePicker value={form.occasion_date} onChange={(v) => set('occasion_date', v)} />
        </div>
        <div className="space-y-1.5">
          <Label>Occasion</Label>
          <Input value={form.occasion_name} onChange={(e) => set('occasion_name', e.target.value)} placeholder="e.g. Birthday" />
        </div>
        {isFood && <div className="space-y-1.5">
          <Label>Food Type</Label>
          <Select value={form.food_type} onValueChange={(v) => set('food_type', v)}>
            <SelectTrigger><SelectValue placeholder="Select food type" /></SelectTrigger>
            <SelectContent>
              {FOOD_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>}
        <div className="space-y-1.5">
          <Label>People Helped</Label>
          <Input type="number" value={form.people_helped} onChange={(e) => set('people_helped', e.target.value)} placeholder="100" />
        </div>
        <div className="space-y-1.5">
          <Label>Location</Label>
          <Input value={form.location} onChange={(e) => set('location', e.target.value)} placeholder="City / Venue" />
        </div>
        <div className="space-y-1.5">
          <Label>Payment Method</Label>
          <Select value={form.payment_method} onValueChange={(v) => set('payment_method', v)}>
            <SelectTrigger><SelectValue placeholder="Select method" /></SelectTrigger>
            <SelectContent>
              {PAYMENT_MODES.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
              {form.payment_method && !(PAYMENT_MODES as readonly string[]).includes(form.payment_method) && <SelectItem value={form.payment_method}>{form.payment_method}</SelectItem>}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Transaction / Reference ID</Label>
          <Input value={form.transaction_id} onChange={(e) => set('transaction_id', e.target.value)} placeholder="TXN123" />
        </div>
        <div className="space-y-1.5">
          <Label>Receipt Number</Label>
          <Input value={form.receipt_number} onChange={(e) => set('receipt_number', e.target.value)} placeholder="Automatic (VPT-2026-00001)" />
        </div>
        <div className="space-y-1.5">
          <Label>{isFood ? 'Food Quantity' : 'Quantity'}</Label>
          <Input value={form.food_quantity} onChange={(e) => set('food_quantity', e.target.value)} placeholder={QUANTITY_HINTS[form.type] || 'e.g. 10 items'} />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label>{isFood ? 'Food Description' : 'Description'}</Label>
          <Input value={form.food_description} onChange={(e) => set('food_description', e.target.value)} placeholder={DESCRIPTION_HINTS[form.type] || 'What was donated?'} />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label>Notes</Label>
          <Textarea value={form.notes} onChange={(e) => set('notes', e.target.value)} rows={2} placeholder="Any additional notes..." />
        </div>
      </div>
      <div className="flex gap-3">
        <Button onClick={handleSubmit} disabled={busy}>
          <Save className="h-4 w-4 mr-2" />
          {busy ? 'Saving...' : isEdit ? 'Save Changes' : 'Record Donation'}
        </Button>
        <Button variant="outline" onClick={onCancel}><X className="h-4 w-4 mr-2" />Cancel</Button>
      </div>
    </div>
  );
}

/** Who an existing donation (or a preset) is for, as the members panel shows it. */
function initialChoice(
  d: Donation | undefined,
  p: { inNameOf?: string; beneficiaryMemberId?: string | null; beneficiaryRelation?: string; familyMemberIds?: string[] },
): BeneficiaryChoice {
  const ids = d ? (d.family_member_ids?.length ? d.family_member_ids : d.beneficiary_member_id ? [d.beneficiary_member_id] : [])
    : p.familyMemberIds?.length ? p.familyMemberIds : p.beneficiaryMemberId ? [p.beneficiaryMemberId] : [];
  const name = (d ? d.other_beneficiary_name || d.in_name_of : p.inNameOf)?.trim() || '';
  const relation = (d ? d.beneficiary_relation : p.beneficiaryRelation) || '';
  let type: BeneficiaryType = (d?.beneficiary_type as BeneficiaryType) || (ids.length ? 'family_member' : name ? (name === 'Whole family' ? 'whole_family' : 'other_name') : 'self');
  if (type === 'family_member' && !ids.length) type = 'self';
  return { type, memberIds: ids, otherName: type === 'other_name' ? name : '', otherRelation: type === 'other_name' && relation !== 'Self' ? relation : '' };
}

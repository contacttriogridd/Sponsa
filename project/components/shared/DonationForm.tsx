'use client';

import { useEffect, useState } from 'react';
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
import { DONATION_REASONS, REASON_META, donorWithPurpose, reasonForCategory } from '@/lib/donation-purpose';
import { BeneficiaryPicker } from '@/components/shared/BeneficiaryPicker';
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
  donation?: Donation;
  onSaved: (donation: Donation) => void;
  onCancel: () => void;
}

export function DonationForm({
  sponsorId, sponsorType = 'regular', sponsorName, sponsorshipRequestId, occasionId, occasionName,
  defaultCategory, occasionDate, donation, onSaved, onCancel,
  inNameOf, beneficiaryMemberId, beneficiaryRelation, reason: presetReason, reminderId,
}: DonationFormProps) {
  const { appUser } = useAuth();
  const isEdit = !!donation;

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
    occasion_date: donation?.occasion_date || occasionDate || '',
    walkin_name: donation?.sponsor_type === 'walkin' ? donation.sponsor_name || '' : '',
    in_name_of: donation?.in_name_of || inNameOf || '',
    beneficiary_member_id: (donation ? donation.beneficiary_member_id : beneficiaryMemberId) || null as string | null,
    beneficiary_relation: donation?.beneficiary_relation || beneficiaryRelation || '',
    reason: donation?.reason || presetReason || (donation ? '' : reasonForCategory(defaultCategory || (sponsorType === 'monthly' ? 'Monthly' : 'General'))),
    reason_detail: donation?.reason_detail || '',
    received: donation ? donation.received !== false : true,
    received_date: donation?.received_date || donation?.donation_date || new Date().toISOString().split('T')[0],
  });
  const [reasonTouched, setReasonTouched] = useState(!!donation?.reason || !!presetReason);

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key: string, value: string | boolean | null) => setForm((f) => ({
    ...f,
    [key]: value,
    // The reason follows the category until it is picked by hand.
    ...(key === 'sponsor_category' && !reasonTouched ? { reason: reasonForCategory(value as string) } : {}),
  }));
  const isFood = form.type === 'Food';
  const isMoney = form.type === 'Money';

  async function handleSubmit() {
    if (isMoney && (!form.amount || isNaN(Number(form.amount)))) { setError('Valid amount is required.'); return; }
    if (form.amount && isNaN(Number(form.amount))) { setError('Enter a valid value.'); return; }
    const walkin = sponsorType === 'walkin';
    if (walkin && !form.walkin_name.trim()) { setError("Enter the donor's name (or \"Anonymous\")."); return; }
    if (form.reason === 'Other' && !form.reason_detail.trim()) { setError('Reason is "Other": please say what the occasion is.'); return; }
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
      occasion_id: occasionId || null,
      occasion_name: form.occasion_name || null,
      in_name_of: form.in_name_of.trim() || null,
      beneficiary_member_id: form.in_name_of.trim() ? form.beneficiary_member_id : null,
      beneficiary_relation: form.beneficiary_relation.trim() || null,
      received: form.received,
      received_date: form.received ? form.received_date || form.donation_date : null,
      ...(reminderId ? { reminder_id: reminderId } : {}),
      reason: form.reason || null,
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
      {sponsorName && sponsorType !== 'walkin' && (
        <div className="p-3 rounded-lg bg-muted text-sm">
          <span className="text-muted-foreground">Sponsor: </span>
          <span className="font-medium">{donorWithPurpose(sponsorName, form)}</span>
          {form.occasion_name && <><span className="text-muted-foreground"> · Occasion: </span><span className="font-medium">{form.occasion_name}</span></>}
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
          <Select value={form.sponsor_category} onValueChange={(v) => set('sponsor_category', v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {DONATION_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{CATEGORY_META[c].icon} {c} · {CATEGORY_META[c].ta}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {sponsorType !== 'walkin' && sponsorId && (
          <div className="sm:col-span-2">
            <BeneficiaryPicker
              sponsorId={sponsorId}
              sponsorType={sponsorType === 'monthly' ? 'monthly' : 'regular'}
              sponsorName={sponsorName || 'Sponsor'}
              value={{ in_name_of: form.in_name_of, beneficiary_member_id: form.beneficiary_member_id, beneficiary_relation: form.beneficiary_relation }}
              onChange={(v) => setForm((f) => ({ ...f, ...v }))}
              onUseOccasion={(c) => { setReasonTouched(true); setForm((f) => ({ ...f, reason: c.reason, occasion_date: c.date })); }}
              hideSuggestion={!!reminderId || isEdit}
            />
          </div>
        )}
        <div className="space-y-1.5">
          <Label>Reason / Occasion</Label>
          <Select value={form.reason || 'none'} onValueChange={(v) => { setReasonTouched(true); set('reason', v === 'none' ? '' : v); }}>
            <SelectTrigger aria-label="Reason / Occasion"><SelectValue placeholder="Select reason" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">— Not set —</SelectItem>
              {DONATION_REASONS.map((r) => <SelectItem key={r} value={r}>{REASON_META[r].icon} {r} · {REASON_META[r].ta}</SelectItem>)}
            </SelectContent>
          </Select>
          <Input
            value={form.reason_detail}
            onChange={(e) => set('reason_detail', e.target.value)}
            placeholder={form.reason === 'Other' ? 'What is the occasion? *' : 'Details (optional), e.g. 60th birthday'}
            aria-label="Reason details"
          />
        </div>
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
          <Label>Sponsored day (occasion date)</Label>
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

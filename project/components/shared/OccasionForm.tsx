'use client';

import { useState } from 'react';
import { Save, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { OccasionFields } from '@/components/shared/OccasionFields';
import { supabase } from '@/lib/supabase/client';
import { occasionKeyOf } from '@/lib/occasion-details';
import { draftFromOccasion, draftToRow, newDraft, validateDraft, type OccasionDraft } from '@/lib/occasion-draft';
import { useOccasionTypes } from '@/lib/use-occasion-types';
import type { SpecialOccasion } from '@/lib/types';
import { DATE_NOT_SET } from '@/lib/occasion-text';

interface OccasionFormProps {
  sponsorId: string;
  occasion?: SpecialOccasion;
  defaultPersonName?: string;
  /** Sponsor's details for defaults; looked up if not given. */
  sponsorPhone?: string | null;
  sponsorDob?: string | null;
  /** A new occasion starts with this type (Change category); default Family Member's Birthday. */
  initialTypeKey?: string;
  onSaved: (occasion: SpecialOccasion) => void;
  onCancel: () => void;
}

export function OccasionForm({ sponsorId, occasion, defaultPersonName, sponsorPhone, sponsorDob, initialTypeKey, onSaved, onCancel }: OccasionFormProps) {
  const types = useOccasionTypes();
  const [draft, setDraft] = useState<OccasionDraft>(() => (occasion ? draftFromOccasion(occasion, occasionKeyOf(occasion)) : newDraft(initialTypeKey || 'family_birthday')));
  // Migration 00038: reminders on/off, and send them to the family member's own number.
  const saved = occasion as (SpecialOccasion & { remind?: boolean; send_to_member?: boolean }) | undefined;
  const [remind, setRemind] = useState(saved?.remind !== false);
  const [toMember, setToMember] = useState(!!saved?.send_to_member);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sponsor = { name: defaultPersonName || occasion?.person_name || '', phone: sponsorPhone, dob: sponsorDob };

  async function handleSubmit() {
    const type = types.find((t) => t.key === draft.type_key);
    const problem = validateDraft(draft, type, sponsor);
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    const base = draftToRow(draft, type, sponsorId, sponsor);
    const write = (row: Record<string, unknown>) => (occasion
      ? supabase.from('special_occasions').update({ ...row, is_auto_generated: occasion.is_auto_generated }).eq('id', occasion.id).select().single()
      : supabase.from('special_occasions').insert(row).select().single());
    // No date (C19): reminders stay off until a date is added.
    let { data, error: err } = await write({ ...base, remind: remind && !!base.occasion_date, send_to_member: toMember });
    // Before migration 00038 these two columns do not exist yet.
    if (err?.code === 'PGRST204' && /(remind|send_to_member)/.test(err.message)) ({ data, error: err } = await write(base));
    setBusy(false);
    if (err) { setError('Unable to save. Please try again.'); return; }
    onSaved(data as SpecialOccasion);
  }

  return (
    <div className="space-y-4">
      {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
      <OccasionFields value={draft} onChange={setDraft} types={types} sponsor={sponsor} />
      <div className="flex items-center gap-2">
        <Switch id="active" checked={draft.active} onCheckedChange={(v) => setDraft((d) => ({ ...d, active: v }))} />
        <Label htmlFor="active" className="cursor-pointer">Active</Label>
      </div>
      <div className="flex items-center gap-2">
        <Switch id="remind" checked={remind} onCheckedChange={setRemind} />
        <Label htmlFor="remind" className="cursor-pointer">Remind every year · நினைவூட்டல்</Label>
      </div>
      {remind && !draft.occasion_date && !Object.values(draft.yearly_dates).some(Boolean) && (draft.type_key !== 'self_birthday' || !sponsor.dob) && (
        <p className="text-xs text-muted-foreground">{DATE_NOT_SET} — no reminder is sent until a date is added.</p>
      )}
      {remind && (
        <div className="flex items-start gap-2">
          <Switch id="to-member" checked={toMember} onCheckedChange={setToMember} />
          <Label htmlFor="to-member" className="cursor-pointer leading-snug">
            Send the reminder to the family member
            <span className="block text-xs font-normal text-muted-foreground">Uses the member&apos;s own WhatsApp / phone; otherwise it goes to the family head.</span>
          </Label>
        </div>
      )}
      <div className="flex gap-3">
        <Button onClick={handleSubmit} disabled={busy}>
          <Save className="h-4 w-4 mr-2" />
          {busy ? 'Saving...' : occasion ? 'Save Changes' : 'Add Occasion'}
        </Button>
        <Button variant="outline" onClick={onCancel}><X className="h-4 w-4 mr-2" />Cancel</Button>
      </div>
    </div>
  );
}

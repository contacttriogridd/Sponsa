'use client';

import { useEffect, useMemo, useState } from 'react';
import { Plus, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/lib/supabase/client';
import { relationshipLabel } from '@/lib/festival';
import { nextOccurrence, occasionEvent } from '@/lib/recurrence';
import { addDays } from '@/lib/star-days';
import { todayIst } from '@/lib/monthly-sponsors';
import { formatDateShort } from '@/lib/constants';
import {
  BENEFICIARY_RELATIONS, REASON_META, birthdayNear, familyRelationFor, reasonForOccasionType, suggestOccasion,
  type BeneficiaryOption, type OccasionCandidate,
} from '@/lib/donation-purpose';
import { cn } from '@/lib/utils';

export interface BeneficiaryValue {
  in_name_of: string;
  beneficiary_member_id: string | null;
  beneficiary_relation: string;
}

interface Props {
  sponsorId: string;
  sponsorType: 'regular' | 'monthly';
  sponsorName: string;
  value: BeneficiaryValue;
  onChange: (v: BeneficiaryValue) => void;
  /** "Use" on the suggested occasion: fills the reason and date too. */
  onUseOccasion: (c: OccasionCandidate) => void;
  /** Hide the suggestion (e.g. the form was opened from a reminder that already says what it is for). */
  hideSuggestion?: boolean;
}

const chip = (active: boolean) => cn(
  'rounded-full border px-3 py-1 text-sm leading-snug text-left break-words max-w-full',
  active ? 'border-primary bg-primary/10 text-primary' : 'border-input text-muted-foreground hover:text-foreground',
);

/**
 * "In the name of": Self, one of the sponsor's saved family members, a new
 * family member (saved to the sponsor right here), or a one-off name. Suggests
 * the beneficiary's saved occasion near today.
 */
export function BeneficiaryPicker({ sponsorId, sponsorType, sponsorName, value, onChange, onUseOccasion, hideSuggestion }: Props) {
  const [members, setMembers] = useState<BeneficiaryOption[]>([]);
  const [candidates, setCandidates] = useState<OccasionCandidate[]>([]);
  const [adding, setAdding] = useState(false);
  const [other, setOther] = useState(!!value.in_name_of && !value.beneficiary_member_id);
  const [draft, setDraft] = useState({ name: '', relation: 'Daughter' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const today = todayIst();

  useEffect(() => {
    if (!sponsorId) return;
    let cancelled = false;
    (async () => {
      const opts: BeneficiaryOption[] = [];
      const cands: OccasionCandidate[] = [];
      if (sponsorType === 'monthly') {
        const [{ data: fam }, { data: me }] = await Promise.all([
          supabase.from('monthly_family_members').select('id, name, relationship, relationship_other, dob').eq('monthly_sponsor_id', sponsorId).order('created_at'),
          supabase.from('monthly_sponsors').select('dob').eq('id', sponsorId).maybeSingle(),
        ]);
        for (const m of (fam || []) as { id: string; name: string; relationship: string; relationship_other: string | null; dob: string | null }[]) {
          const relation = relationshipLabel(m);
          opts.push({ memberId: m.id, name: m.name, relation });
          if (m.dob) cands.push({ memberId: m.id, name: m.name, relation, reason: 'Birthday', date: birthdayNear(m.dob, today) });
        }
        if (me?.dob) cands.push({ memberId: null, name: sponsorName, relation: 'Self', reason: 'Birthday', date: birthdayNear(me.dob as string, today) });
      } else {
        const [{ data: fam }, { data: occ }] = await Promise.all([
          supabase.from('family_members').select('id, full_name, relationship').eq('sponsor_id', sponsorId).order('created_at'),
          supabase.from('special_occasions').select('*').eq('sponsor_id', sponsorId).eq('active', true),
        ]);
        const famRows = (fam || []) as { id: string; full_name: string; relationship: string }[];
        for (const m of famRows) opts.push({ memberId: m.id, name: m.full_name, relation: m.relationship });
        for (const o of (occ || []) as Parameters<typeof occasionEvent>[0][] & { id: string; person_name: string; family_member_id: string | null; relationship: string | null; occasion_type: string }[]) {
          const date = nextOccurrence(occasionEvent(o, today), addDays(today, -7));
          if (!date) continue;
          const member = famRows.find((m) => m.id === o.family_member_id);
          cands.push({
            memberId: o.family_member_id || null, name: member?.full_name || o.person_name || sponsorName,
            relation: member?.relationship || (o.family_member_id ? o.relationship || '' : 'Self'),
            reason: reasonForOccasionType(o.occasion_type), date, occasionId: o.id,
          });
        }
      }
      if (!cancelled) { setMembers(opts); setCandidates(cands); }
    })();
    return () => { cancelled = true; };
  }, [sponsorId, sponsorType, sponsorName, today]);

  const isSelf = !value.in_name_of && !other;
  const suggestion = useMemo(
    () => (hideSuggestion ? null : suggestOccasion(candidates, today, value.beneficiary_member_id ?? (isSelf ? 'any' : undefined))),
    [candidates, today, value.beneficiary_member_id, isSelf, hideSuggestion],
  );

  function pickSelf() { setOther(false); setAdding(false); onChange({ in_name_of: '', beneficiary_member_id: null, beneficiary_relation: 'Self' }); }
  function pickMember(m: BeneficiaryOption) { setOther(false); setAdding(false); onChange({ in_name_of: m.name, beneficiary_member_id: m.memberId, beneficiary_relation: m.relation }); }
  function pickOther() { setOther(true); setAdding(false); onChange({ in_name_of: '', beneficiary_member_id: null, beneficiary_relation: '' }); }

  async function saveMember() {
    const name = draft.name.trim();
    if (!name) { setError('Enter the name.'); return; }
    setSaving(true); setError('');
    const rel = familyRelationFor(sponsorType, draft.relation);
    const res = sponsorType === 'monthly'
      ? await supabase.from('monthly_family_members').insert({ monthly_sponsor_id: sponsorId, name, relationship: rel.relationship, relationship_other: rel.relationship_other }).select('id').single()
      : await supabase.from('family_members').insert({ sponsor_id: sponsorId, full_name: name, relationship: rel.relationship, notes: rel.relationship_other }).select('id').single();
    setSaving(false);
    if (res.error) {
      setError(res.error.code === '23514' ? 'This relation needs database migration 00035. Pick another relation, or run the migration.' : 'Could not save the family member.');
      return;
    }
    const m = { memberId: res.data.id as string, name, relation: draft.relation === 'Other' ? 'Other' : draft.relation };
    setMembers((list) => [...list, m]);
    setDraft({ name: '', relation: 'Daughter' });
    pickMember(m);
  }

  return (
    <div className="space-y-2">
      <Label>In the name of · யார் பெயரில்</Label>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={chip(isSelf)} onClick={pickSelf}>Self · {sponsorName}</button>
        {members.map((m) => (
          <button key={m.memberId} type="button" className={chip(value.beneficiary_member_id === m.memberId)} onClick={() => pickMember(m)}>
            {m.name} <span className="opacity-70">({m.relation})</span>
          </button>
        ))}
        <button type="button" className={chip(adding)} onClick={() => { setAdding(true); setOther(false); }}>
          <Plus className="inline h-3.5 w-3.5 -mt-0.5" /> Add family member
        </button>
        <button type="button" className={chip(other)} onClick={pickOther}>Other name</button>
      </div>

      {adding && (
        <div className="rounded-lg border border-border p-3 space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_10rem] gap-2">
            <Input value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder="Name, e.g. Magizh" aria-label="Family member name" />
            <Select value={draft.relation} onValueChange={(v) => setDraft((d) => ({ ...d, relation: v }))}>
              <SelectTrigger aria-label="Relation"><SelectValue /></SelectTrigger>
              <SelectContent>
                {BENEFICIARY_RELATIONS.filter((r) => r.value !== 'Self').map((r) => <SelectItem key={r.value} value={r.value}>{r.value} · {r.ta}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
          <div className="flex gap-2">
            <Button type="button" size="sm" onClick={saveMember} disabled={saving}>{saving ? 'Saving…' : 'Save to sponsor'}</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}><X className="h-4 w-4" /></Button>
          </div>
        </div>
      )}

      {other && (
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_10rem] gap-2">
          <Input value={value.in_name_of} onChange={(e) => onChange({ ...value, in_name_of: e.target.value, beneficiary_member_id: null })} placeholder="Name, e.g. Late Sri Raman" aria-label="In the name of" />
          <Select value={value.beneficiary_relation || 'none'} onValueChange={(v) => onChange({ ...value, beneficiary_relation: v === 'none' ? '' : v })}>
            <SelectTrigger aria-label="Relation"><SelectValue placeholder="Relation" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Relation: not set</SelectItem>
              {BENEFICIARY_RELATIONS.filter((r) => r.value !== 'Self').map((r) => <SelectItem key={r.value} value={r.value}>{r.value} · {r.ta}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}

      {suggestion && (
        <button
          type="button"
          onClick={() => { pickMember({ memberId: suggestion.memberId, name: suggestion.memberId ? suggestion.name : '', relation: suggestion.relation }); if (!suggestion.memberId) pickSelf(); onUseOccasion(suggestion); }}
          className="w-full text-left rounded-lg border border-dashed border-primary/40 bg-primary/5 px-3 py-2 text-sm"
        >
          <Sparkles className="inline h-4 w-4 mr-1 text-primary -mt-0.5" />
          Suggested: {REASON_META[suggestion.reason].icon} {suggestion.name}{suggestion.relation && suggestion.relation !== 'Self' ? ` (${suggestion.relation})` : ''} · {suggestion.reason} · {formatDateShort(suggestion.date)}
          <span className="text-primary font-medium"> — use</span>
        </button>
      )}
    </div>
  );
}

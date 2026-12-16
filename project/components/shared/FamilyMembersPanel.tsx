'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, Plus, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DatePicker } from '@/components/shared/DatePicker';
import { supabase } from '@/lib/supabase/client';
import { relationshipLabel } from '@/lib/festival';
import { nextOccurrence, occasionEvent } from '@/lib/recurrence';
import { addDays } from '@/lib/star-days';
import { todayIst } from '@/lib/monthly-sponsors';
import { familyRelationFor } from '@/lib/donation-purpose';
import {
  nearestYearly, nextOccasionByMember, nextOccasionText, reasonForOccasion, relationMeta,
  type BeneficiaryType, type MemberOccasion,
} from '@/lib/donation-masters';
import { useDonationMasters } from '@/lib/donation-masters-store';
import { isUnsavedPerson, mergeFamilyPeople, personByName } from '@/lib/family-people';
import { cn } from '@/lib/utils';

export interface FamilyMember { id: string; name: string; relation: string }

const live = (m: { active?: boolean | null; deleted_at?: string | null }) => m.active !== false && !m.deleted_at;

/**
 * A family head's members (active, not deleted) and their saved occasions,
 * each with its next date. Regular sponsors: family_members + special_occasions;
 * monthly sponsors: monthly_family_members' and the sponsor's own date of birth.
 */
export function useFamilyData(sponsorId: string, sponsorType: 'regular' | 'monthly' | 'walkin', headName: string) {
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [occasions, setOccasions] = useState<MemberOccasion[]>([]);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  const today = todayIst();

  useEffect(() => {
    if (!sponsorId || sponsorType === 'walkin') { setMembers([]); setOccasions([]); return; }
    let cancelled = false;
    setLoading(true);
    (async () => {
      let ms: FamilyMember[] = [];
      const occ: MemberOccasion[] = [];
      type Occ = Parameters<typeof occasionEvent>[0] & { id: string; sponsor_id: string; person_name: string; family_member_id: string | null; relationship: string | null; occasion_type: string; occasion_type_key?: string | null };
      type MonthlyMember = { id: string; monthly_sponsor_id: string; name: string; relationship: string; relationship_other: string | null; dob: string | null; active?: boolean; deleted_at?: string | null };
      type RegularMember = { id: string; full_name: string; relationship: string; notes?: string | null; active?: boolean; deleted_at?: string | null };
      const regularRelation = (m: RegularMember) => (m.relationship === 'Other' && m.notes && m.notes.length <= 30 ? m.notes : m.relationship);
      // Relatives saved on the sponsor's occasions (e.g. a child's birthday on the Add Sponsor form) without a family member record.
      const occasionPeople = (rows: Occ[]) => rows.filter((o) => !o.family_member_id).map((o) => ({ id: `occ:${o.id}`, name: o.person_name, relation: o.relationship }));
      const addOccasions = (rows: Occ[]) => {
        for (const o of rows) {
          if (o.family_member_id && !ms.some((m) => m.id === o.family_member_id)) continue;
          const date = nextOccurrence(occasionEvent(o, today), addDays(today, -30));
          if (!date) continue;
          const self = !o.family_member_id && (!o.relationship || o.relationship.trim().toLowerCase() === 'self');
          const member = o.family_member_id ? ms.find((m) => m.id === o.family_member_id) : self ? undefined : personByName(ms, o.person_name);
          occ.push({
            memberId: member?.id || null, name: member?.name || o.person_name || headName,
            relation: member?.relation || (self ? 'Self' : o.relationship || ''),
            reasonKey: reasonForOccasion(o.occasion_type_key || o.occasion_type), date, occasionId: o.id,
          });
        }
      };
      if (sponsorType === 'monthly') {
        const [{ data: fam }, { data: me }] = await Promise.all([
          supabase.from('monthly_family_members').select('*').eq('monthly_sponsor_id', sponsorId).order('created_at'),
          supabase.from('monthly_sponsors').select('dob, sponsor_id').eq('id', sponsorId).maybeSingle(),
        ]);
        const saved: FamilyMember[] = [];
        for (const m of ((fam || []) as MonthlyMember[]).filter(live)) {
          const relation = relationshipLabel(m);
          saved.push({ id: m.id, name: m.name, relation });
          if (m.dob) occ.push({ memberId: m.id, name: m.name, relation, reasonKey: 'birthday', date: nearestYearly(m.dob, today) });
        }
        // Linked to a regular sponsor: that family's members and relatives are this family too.
        const linked = (me as { sponsor_id?: string | null } | null)?.sponsor_id;
        const extras: { id: string; name: string | null; relation: string | null }[] = [];
        if (linked) {
          const [{ data: rf }, { data: ro }] = await Promise.all([
            supabase.from('family_members').select('*').eq('sponsor_id', linked).order('created_at'),
            supabase.from('special_occasions').select('*').eq('sponsor_id', linked).eq('active', true),
          ]);
          for (const m of ((rf || []) as RegularMember[]).filter(live)) extras.push({ id: `fm:${m.id}`, name: m.full_name, relation: regularRelation(m) });
          extras.push(...occasionPeople((ro || []) as Occ[]));
        }
        ms = mergeFamilyPeople(saved, extras, headName);
        if (me?.dob) occ.push({ memberId: null, name: headName, relation: 'Self', reasonKey: 'birthday', date: nearestYearly(me.dob as string, today) });
      } else {
        const [{ data: fam }, { data: rows }, { data: linkedMonthly }] = await Promise.all([
          supabase.from('family_members').select('*').eq('sponsor_id', sponsorId).order('created_at'),
          supabase.from('special_occasions').select('*').eq('sponsor_id', sponsorId).eq('active', true),
          supabase.from('monthly_sponsors').select('id, name, relationship, deleted_at').eq('sponsor_id', sponsorId),
        ]);
        const saved = ((fam || []) as RegularMember[]).filter(live).map((m) => ({ id: m.id, name: m.full_name, relation: regularRelation(m) }));
        // Monthly sponsors linked to this sponsor are relatives; so are their family members.
        const monthly = ((linkedMonthly || []) as { id: string; name: string; relationship: string | null; deleted_at?: string | null }[]).filter((m) => !m.deleted_at);
        const { data: monthlyFam } = monthly.length
          ? await supabase.from('monthly_family_members').select('*').in('monthly_sponsor_id', monthly.map((m) => m.id))
          : { data: [] };
        ms = mergeFamilyPeople(saved, [
          ...occasionPeople((rows || []) as Occ[]),
          ...monthly.map((m) => ({ id: `ms:${m.id}`, name: m.name, relation: m.relationship })),
          ...((monthlyFam || []) as MonthlyMember[]).filter(live).map((m) => ({ id: `mfm:${m.id}`, name: m.name, relation: relationshipLabel(m) })),
        ], headName);
        addOccasions((rows || []) as Occ[]);
      }
      if (!cancelled) { setMembers(ms); setOccasions(occ); setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [sponsorId, sponsorType, headName, today, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { members, occasions, loading, reload, today };
}

export interface BeneficiaryChoice {
  type: BeneficiaryType;
  memberIds: string[];
  otherName: string;
  otherRelation: string;
}

interface PanelProps {
  sponsorId: string;
  sponsorType: 'regular' | 'monthly';
  headName: string;
  members: FamilyMember[];
  occasions: MemberOccasion[];
  today: string;
  loading?: boolean;
  value: BeneficiaryChoice;
  onChange: (v: BeneficiaryChoice) => void;
  /** A member was added: reload, then select it. */
  onMemberAdded: (m: FamilyMember) => void;
}

const row = (active: boolean) => cn(
  'flex w-full items-start gap-3 rounded-lg border px-3 py-2 text-left text-sm transition-colors',
  active ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
);

/**
 * "Family Members of <Head>": Self first, then each member with a relation chip
 * and the next occasion; tick one or more, or "Whole family", or another name.
 * A collapsible card on phones; always open on wide screens.
 */
export function FamilyMembersPanel({ sponsorId, sponsorType, headName, members, occasions, today, loading, value, onChange, onMemberAdded }: PanelProps) {
  const [open, setOpen] = useState(true);
  const [adding, setAdding] = useState(false);
  const { windowDays } = useDonationMasters();
  const next = useMemo(() => nextOccasionByMember(occasions, today, Math.max(windowDays, 1)), [occasions, today, windowDays]);

  const isSelf = value.type === 'self';
  const [saving, setSaving] = useState<string | null>(null);
  // A relative saved elsewhere (occasion, linked monthly sponsor): saved as this sponsor's family member when first picked.
  async function pick(m: FamilyMember) {
    if (!isUnsavedPerson(m.id)) { toggle(m.id); return; }
    setSaving(m.id);
    const res = await insertFamilyMember(sponsorType, sponsorId, m.name, m.relation, null);
    setSaving(null);
    if (!res.error) onMemberAdded({ id: res.data.id as string, name: m.name, relation: m.relation });
  }
  const toggle = (id: string) => {
    const ids = value.type === 'family_member' ? value.memberIds : [];
    const nextIds = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    onChange({ ...value, type: nextIds.length ? 'family_member' : 'self', memberIds: nextIds });
  };
  const summary = value.type === 'self' ? `Self — ${headName}`
    : value.type === 'whole_family' ? 'Whole family'
      : value.type === 'other_name' ? value.otherName || 'Other name'
        : members.filter((m) => value.memberIds.includes(m.id)).map((m) => m.name).join(', ');

  const occLine = (key: string) => {
    const o = next.get(key);
    return o ? <span className="block text-xs text-muted-foreground break-words">{nextOccasionText(o, today)}</span> : null;
  };

  return (
    <div className="rounded-xl border border-border bg-card">
      <button type="button" className="flex w-full items-center gap-2 px-3 py-2.5 text-left lg:cursor-default" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Users className="h-4 w-4 text-primary shrink-0" />
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-medium break-words">Family Members of {headName}</span>
          <span className="block text-xs text-muted-foreground break-words">For: {summary}</span>
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform lg:hidden', open && 'rotate-180')} />
      </button>
      <div className={cn('space-y-2 px-3 pb-3', !open && 'hidden lg:block')}>
        <button type="button" className={row(isSelf)} onClick={() => onChange({ ...value, type: 'self', memberIds: [] })}>
          <Checkbox checked={isSelf} className="mt-0.5 pointer-events-none" tabIndex={-1} aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="font-medium break-words">Self — {headName}</span>
            <span className="ml-1.5 inline-block rounded-full bg-muted px-2 py-0.5 text-[11px]">Family head</span>
            {occLine('self')}
          </span>
        </button>

        {loading && !members.length && <p className="text-xs text-muted-foreground px-1">Loading family members…</p>}
        {!loading && !members.length && (
          <div className="rounded-lg border border-dashed border-border px-3 py-3 text-center text-sm text-muted-foreground">
            No family members added yet.
            <Button type="button" variant="link" size="sm" className="h-auto p-0 ml-1" onClick={() => setAdding(true)}>Add one now</Button>
          </div>
        )}
        {members.map((m) => {
          const checked = value.type === 'family_member' && value.memberIds.includes(m.id);
          const rel = relationMeta(m.relation);
          return (
            <button key={m.id} type="button" className={row(checked)} onClick={() => pick(m)} disabled={saving === m.id}>
              <Checkbox checked={checked} className="mt-0.5 pointer-events-none" tabIndex={-1} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="font-medium break-words">{m.name}</span>
                {rel.en && <span className="ml-1.5 inline-block rounded-full bg-primary/10 text-primary px-2 py-0.5 text-[11px]">{rel.en}{rel.ta && rel.ta !== rel.en ? ` · ${rel.ta}` : ''}</span>}
                {occLine(m.id)}
              </span>
            </button>
          );
        })}

        <div className="flex flex-wrap gap-2 pt-1">
          {members.length > 0 && (
            <Button type="button" size="sm" variant={value.type === 'whole_family' ? 'default' : 'outline'} onClick={() => onChange({ ...value, type: 'whole_family', memberIds: [] })}>
              Whole family · முழு குடும்பம்
            </Button>
          )}
          <Button type="button" size="sm" variant={value.type === 'other_name' ? 'default' : 'outline'} onClick={() => onChange({ ...value, type: 'other_name', memberIds: [] })}>
            Other name
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4 mr-1" />Add family member
          </Button>
        </div>

        {value.type === 'other_name' && (
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_11rem] gap-2">
            <Input value={value.otherName} onChange={(e) => onChange({ ...value, otherName: e.target.value })} placeholder="Name, e.g. Late Sri Raman" aria-label="Other name" />
            <RelationSelect value={value.otherRelation} onChange={(v) => onChange({ ...value, otherRelation: v })} allowNone />
          </div>
        )}
      </div>

      <AddFamilyMemberDialog
        open={adding}
        onOpenChange={setAdding}
        sponsorId={sponsorId}
        sponsorType={sponsorType}
        onAdded={(m) => { setAdding(false); onMemberAdded(m); }}
      />
    </div>
  );
}

/** Relation from Settings → Relations (active ones; "Self" left out). */
export function RelationSelect({ value, onChange, allowNone }: { value: string; onChange: (v: string) => void; allowNone?: boolean }) {
  const { relations } = useDonationMasters();
  const list = relations.filter((r) => r.key !== 'self');
  const known = !value || list.some((r) => r.name_en === value);
  return (
    <Select value={value || 'none'} onValueChange={(v) => onChange(v === 'none' ? '' : v)}>
      <SelectTrigger aria-label="Relation"><SelectValue placeholder="Relation" /></SelectTrigger>
      <SelectContent>
        {allowNone && <SelectItem value="none">Relation: not set</SelectItem>}
        {list.map((r) => <SelectItem key={r.key} value={r.name_en}>{r.name_en} · {r.name_ta}</SelectItem>)}
        {!known && <SelectItem value={value}>{value}</SelectItem>}
      </SelectContent>
    </Select>
  );
}

const OCCASION_KINDS = [
  { value: 'none', label: 'No occasion' },
  { value: 'birthday', label: '🎂 Birthday (from date of birth)' },
  { value: 'wedding_anniversary', label: '💍 Wedding Anniversary' },
  { value: 'death_anniversary', label: '🪔 Death Anniversary / Memorial' },
] as const;

/** Saves a family member with the relation from the master; before migration 00038 an unlisted relation is kept as "Other" + note. */
export async function insertFamilyMember(sponsorType: 'regular' | 'monthly', sponsorId: string, name: string, relation: string, dob: string | null) {
  const direct: Record<string, unknown> = sponsorType === 'monthly'
    ? { monthly_sponsor_id: sponsorId, name, relationship: relation, relationship_other: null, dob }
    : { sponsor_id: sponsorId, full_name: name, relationship: relation, dob };
  const table = sponsorType === 'monthly' ? 'monthly_family_members' : 'family_members';
  let res = await supabase.from(table).insert(direct).select('id').single();
  if (res.error?.code === '23514') {
    const rel = familyRelationFor(sponsorType, relation);
    const fallback: Record<string, unknown> = sponsorType === 'monthly'
      ? { ...direct, relationship: rel.relationship, relationship_other: rel.relationship_other }
      : { ...direct, relationship: rel.relationship, notes: rel.relationship_other };
    res = await supabase.from(table).insert(fallback).select('id').single();
  }
  return res;
}

/** "+ Add family member": name, relation, optional date of birth or occasion. */
export function AddFamilyMemberDialog({ open, onOpenChange, sponsorId, sponsorType, onAdded }: {
  open: boolean; onOpenChange: (o: boolean) => void; sponsorId: string; sponsorType: 'regular' | 'monthly'; onAdded: (m: FamilyMember) => void;
}) {
  const [draft, setDraft] = useState({ name: '', relation: 'Daughter', dob: '', kind: 'none' as string, date: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { if (open) { setDraft({ name: '', relation: 'Daughter', dob: '', kind: 'none', date: '' }); setError(''); } }, [open]);

  async function save() {
    const name = draft.name.trim();
    if (!name) { setError('Enter the name.'); return; }
    if (!draft.relation) { setError('Choose the relation.'); return; }
    const occDate = draft.kind === 'birthday' ? draft.dob : draft.date;
    if (draft.kind !== 'none' && !occDate) { setError('Choose the date of the occasion.'); return; }
    setBusy(true); setError('');
    const res = await insertFamilyMember(sponsorType, sponsorId, name, draft.relation, draft.dob || (draft.kind === 'birthday' ? occDate : null) || null);
    if (res.error) {
      setBusy(false);
      setError(res.error.code === '23514' ? 'This relation needs database migration 00038. Pick another relation, or run the migration.' : 'Could not save the family member.');
      return;
    }
    const id = res.data.id as string;
    // Regular sponsors: the occasion is saved too, so its yearly reminder is made.
    if (sponsorType === 'regular' && draft.kind !== 'none' && occDate) {
      const type = draft.kind === 'birthday' ? { occasion_type: 'Birthday', occasion_type_key: 'family_birthday' }
        : draft.kind === 'wedding_anniversary' ? { occasion_type: 'Wedding Anniversary', occasion_type_key: 'wedding_anniversary' }
          : { occasion_type: 'Death Anniversary', occasion_type_key: 'death_anniversary' };
      await supabase.from('special_occasions').insert({
        sponsor_id: sponsorId, family_member_id: id, person_name: name, relationship: draft.relation,
        ...type, occasion_date: occDate, recurring_yearly: true, is_auto_generated: draft.kind === 'birthday', active: true,
      });
    }
    setBusy(false);
    onAdded({ id, name, relation: draft.relation });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Add family member</DialogTitle></DialogHeader>
        <div className="space-y-3">
          {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
          <div className="space-y-1.5">
            <Label>Name <span className="text-destructive">*</span></Label>
            <Input value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder="e.g. Magizh" autoFocus />
          </div>
          <div className="space-y-1.5">
            <Label>Relation to the family head <span className="text-destructive">*</span></Label>
            <RelationSelect value={draft.relation} onChange={(v) => setDraft((d) => ({ ...d, relation: v }))} />
          </div>
          <div className="space-y-1.5">
            <Label>Date of birth (optional)</Label>
            <DatePicker value={draft.dob} onChange={(v) => setDraft((d) => ({ ...d, dob: v }))} />
          </div>
          <div className="space-y-1.5">
            <Label>Occasion to remember (optional)</Label>
            <Select value={draft.kind} onValueChange={(v) => setDraft((d) => ({ ...d, kind: v }))}>
              <SelectTrigger aria-label="Occasion"><SelectValue /></SelectTrigger>
              <SelectContent>
                {OCCASION_KINDS.filter((k) => sponsorType === 'regular' || k.value === 'none' || k.value === 'birthday').map((k) => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}
              </SelectContent>
            </Select>
            {draft.kind !== 'none' && draft.kind !== 'birthday' && <DatePicker value={draft.date} onChange={(v) => setDraft((d) => ({ ...d, date: v }))} />}
            {draft.kind === 'birthday' && !draft.dob && <p className="text-xs text-muted-foreground">Enter the date of birth above.</p>}
          </div>
          <div className="flex gap-2 pt-1">
            <Button type="button" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save and select'}</Button>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

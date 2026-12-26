'use client';

import { useMemo, useState } from 'react';
import { ArrowRightLeft, CheckCircle2, Tags, Trash2, X, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { MoveSponsorDialog } from '@/components/shared/MoveSponsorDialog';
import { useSponsorPermissions } from '@/components/shared/SponsorActionsMenu';
import { supabase } from '@/lib/supabase/client';
import { useOccasionTypes } from '@/lib/use-occasion-types';
import { draftFromOccasion, draftToRow, validateDraft } from '@/lib/occasion-draft';
import { donationCategoryOfType, occasionCategory, occasionKeyOf } from '@/lib/occasion-details';
import { CATEGORY_META, DONATION_CATEGORIES } from '@/lib/donations';
import { RECURRENCE_OPTIONS } from '@/lib/monthly-reminders';
import { notifyDrawerDataChanged } from '@/lib/drawer-store';
import { deleteSponsor, loadMoveContext, moveSponsor, refreshReminders } from '@/lib/sponsor-actions-store';
import {
  ACTION_LABELS, KIND_LABELS, actionError, bulkSummary, missingForMove, moveDetailsPayload, otherKind,
  type BulkResult, type SponsorKind,
} from '@/lib/sponsor-move';
import type { SpecialOccasion, Sponsor } from '@/lib/types';

export interface BulkItem { id: string; name: string }

type Action = 'move' | 'category' | 'delete' | null;
const NONE = 'none';

/**
 * Bulk actions bar (26 Dec 2026): Move, Change category and Delete for the ticked sponsors.
 * The count is shown before confirming; afterwards how many succeeded, and the ones that
 * need missing details (each can be opened on its own).
 */
export function BulkSponsorActions({ kind, items, onClear, onDone }: { kind: SponsorKind; items: BulkItem[]; onClear: () => void; onDone: () => void }) {
  const { canEdit, isAdmin } = useSponsorPermissions();
  const types = useOccasionTypes();
  const [action, setAction] = useState<Action>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<BulkResult[] | null>(null);
  const [category, setCategory] = useState('');
  const [fromType, setFromType] = useState('');
  const [toType, setToType] = useState('');
  const [recurrence, setRecurrence] = useState('');
  const [single, setSingle] = useState<string | null>(null);
  const to = otherKind(kind);
  const activeTypes = useMemo(() => types.filter((t) => t.is_active !== false), [types]);

  if (!canEdit || items.length === 0) return null;

  function open(a: Action) { setAction(a); setResults(null); setProgress(0); setCategory(''); setFromType(''); setToType(''); setRecurrence(''); }
  function close() {
    if (busy) return;
    const changed = results?.some((r) => r.ok);
    setAction(null); setResults(null);
    if (changed) { notifyDrawerDataChanged(); onDone(); }
  }

  async function runAll(each: (item: BulkItem) => Promise<BulkResult>) {
    setBusy(true); setProgress(0);
    const out: BulkResult[] = [];
    // One at a time: each move / delete is its own transaction, and a failure stops only that one.
    for (const item of items) {
      try { out.push(await each(item)); } catch (e) { out.push({ id: item.id, name: item.name, ok: false, reason: (e as Error).message }); }
      setProgress(out.length);
    }
    setResults(out);
    setBusy(false);
    const ok = out.filter((r) => r.ok).length;
    if (ok) toast.success(bulkSummary(out, action === 'delete' ? 'deleted' : action === 'move' ? 'moved' : 'changed'));
    else toast.error('Nothing was changed.');
  }

  const moveOne = async (item: BulkItem): Promise<BulkResult> => {
    const ctx = await loadMoveContext(kind, item.id);
    const details = { ...ctx.prefill, sponsor_category: category || ctx.prefill.sponsor_category };
    const missing = missingForMove(kind, ctx.phone, details, ctx.existing);
    if (missing.length) return { id: item.id, name: item.name, ok: false, reason: `Needs: ${missing.join(', ')}` };
    await moveSponsor(kind, item.id, moveDetailsPayload(kind, details, ctx.plan));
    const dup = ctx.duplicates.length ? ` (same number already there: ${ctx.duplicates.map((d) => d.name).join(', ')})` : '';
    return { id: item.id, name: item.name, ok: true, reason: dup ? `Moved${dup}` : undefined };
  };

  const categoryOne = async (item: BulkItem): Promise<BulkResult> => {
    if (kind === 'monthly') {
      const { error } = await supabase.from('monthly_sponsors').update({ reminder_recurrence: recurrence }).eq('id', item.id);
      if (error) throw new Error(actionError(error));
      return { id: item.id, name: item.name, ok: true };
    }
    const [s, o] = await Promise.all([
      supabase.from('sponsors').select('*').eq('id', item.id).single(),
      supabase.from('special_occasions').select('*').eq('sponsor_id', item.id).eq('active', true),
    ]);
    const sponsor = s.data as Sponsor;
    const events = (o.data || []) as SpecialOccasion[];
    const matches = events.filter((e) => occasionKeyOf(e) === fromType);
    const fromName = types.find((t) => t.key === fromType)?.name_en || fromType;
    if (!matches.length) return { id: item.id, name: item.name, ok: false, reason: `No ${fromName} event` };
    const type = types.find((t) => t.key === toType);
    const defaults = { name: sponsor.full_name, dob: sponsor.dob || '', phone: sponsor.whatsapp || sponsor.phone || '' };
    for (const e of matches) {
      const draft = draftFromOccasion({ ...e, occasion_type_key: toType }, toType);
      const problem = validateDraft(draft, type, defaults);
      // Star Birthday is kept by star; a date alone is not enough.
      if (toType === 'star_birthday' && e.star == null && !Object.keys(e.yearly_dates || {}).length) return { id: item.id, name: item.name, ok: false, reason: 'Needs: Natchathiram (star) — open Change category for this sponsor' };
      if (type?.needs_person_name && !e.person_name?.trim()) return { id: item.id, name: item.name, ok: false, reason: 'Needs: whose event (name)' };
      if (problem) return { id: item.id, name: item.name, ok: false, reason: `Needs: ${problem}` };
      const { error } = await supabase.from('special_occasions').update({ ...draftToRow(draft, type, item.id, defaults), is_auto_generated: e.is_auto_generated }).eq('id', e.id);
      if (error) throw new Error(actionError(error));
    }
    const before = donationCategoryOfType(fromType, occasionCategory(matches[0]));
    if (sponsor.sponsor_category !== 'Monthly' && (!sponsor.sponsor_category || sponsor.sponsor_category === before || events.length <= 1)) {
      await supabase.from('sponsors').update({ sponsor_category: donationCategoryOfType(toType, type?.category) }).eq('id', item.id);
    }
    return { id: item.id, name: item.name, ok: true };
  };

  const deleteOne = async (item: BulkItem): Promise<BulkResult> => {
    await deleteSponsor(kind, item.id);
    return { id: item.id, name: item.name, ok: true };
  };

  async function confirm() {
    if (action === 'move') await runAll(moveOne);
    if (action === 'category') {
      if (kind === 'sponsor' && (!fromType || !toType)) { toast.error('Choose both categories.'); return; }
      if (kind === 'monthly' && !recurrence) { toast.error('Choose the monthly day.'); return; }
      await runAll(categoryOne);
    }
    if (action === 'delete') await runAll(deleteOne);
    if (action !== 'delete') await refreshReminders();
  }

  const title = action === 'move' ? `${ACTION_LABELS.move}: ${KIND_LABELS[kind]} → ${KIND_LABELS[to]}` : action === 'category' ? ACTION_LABELS.category : ACTION_LABELS.delete;
  const failed = (results || []).filter((r) => !r.ok);
  const notes = (results || []).filter((r) => r.ok && r.reason);

  return (
    <>
      <div className="sticky top-0 z-20 -mx-1 rounded-xl border border-primary/30 bg-card/95 backdrop-blur p-2 shadow-sm flex flex-wrap items-center gap-2">
        <span className="px-2 text-sm font-medium">{items.length} {ACTION_LABELS.selected}</span>
        <div className="flex flex-wrap gap-2 ml-auto">
          <Button size="sm" className="h-10" onClick={() => open('move')}><ArrowRightLeft className="h-4 w-4 mr-1.5" />{ACTION_LABELS.move}</Button>
          <Button size="sm" variant="outline" className="h-10" onClick={() => open('category')}><Tags className="h-4 w-4 mr-1.5" />{ACTION_LABELS.category}</Button>
          {isAdmin && <Button size="sm" variant="outline" className="h-10 text-destructive hover:text-destructive hover:bg-destructive/10" onClick={() => open('delete')}><Trash2 className="h-4 w-4 mr-1.5" />{ACTION_LABELS.delete}</Button>}
          <Button size="icon" variant="ghost" className="h-10 w-10" aria-label="Clear selection" onClick={onClear}><X className="h-4 w-4" /></Button>
        </div>
      </div>

      <Dialog open={!!action} onOpenChange={(o) => { if (!o) close(); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="break-words">{title}</DialogTitle>
            <DialogDescription>
              {results ? bulkSummary(results, action === 'delete' ? 'deleted' : action === 'move' ? 'moved' : 'changed')
                : `${items.length} sponsor${items.length === 1 ? '' : 's'} selected. Each is done on its own; one that needs details is skipped and listed.`}
            </DialogDescription>
          </DialogHeader>

          {!results ? (
            <div className="space-y-4 min-w-0">
              <ul className="max-h-40 overflow-y-auto rounded-lg border border-border divide-y divide-border text-sm">
                {items.map((i) => <li key={i.id} className="px-3 py-1.5 break-words">{i.name}</li>)}
              </ul>
              {action === 'move' && to === 'sponsor' && (
                <div className="space-y-1.5">
                  <Label>Category for Sponsors · வகை</Label>
                  <Select value={category || NONE} onValueChange={(v) => setCategory(v === NONE ? '' : v)}>
                    <SelectTrigger className="h-11" aria-label="Category"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Keep each one&apos;s earlier category</SelectItem>
                      {DONATION_CATEGORIES.filter((c) => c !== 'Monthly').map((c) => <SelectItem key={c} value={c}>{CATEGORY_META[c].icon} {c} · {CATEGORY_META[c].ta}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">Sponsors also need a mobile number; anyone without one is listed to fill in.</p>
                </div>
              )}
              {action === 'move' && to === 'monthly' && (
                <p className="text-xs text-muted-foreground">Star, Raasi and payment day can be added later with Edit. Events with no Monthly field are kept and restored if moved back.</p>
              )}
              {action === 'category' && kind === 'sponsor' && (
                <div className="grid gap-3">
                  <div className="space-y-1.5">
                    <Label>From · இருந்து</Label>
                    <Select value={fromType || undefined} onValueChange={setFromType}>
                      <SelectTrigger className="h-11" aria-label="From category"><SelectValue placeholder="Current category" /></SelectTrigger>
                      <SelectContent>{activeTypes.map((t) => <SelectItem key={t.key} value={t.key}>{t.icon} {t.name_en} · {t.name_ta}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>To · மாற்ற</Label>
                    <Select value={toType || undefined} onValueChange={setToType}>
                      <SelectTrigger className="h-11" aria-label="To category"><SelectValue placeholder="New category" /></SelectTrigger>
                      <SelectContent>{activeTypes.filter((t) => t.key !== fromType).map((t) => <SelectItem key={t.key} value={t.key}>{t.icon} {t.name_en} · {t.name_ta}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                </div>
              )}
              {action === 'category' && kind === 'monthly' && (
                <div className="space-y-1.5">
                  <Label>Gives on · வழங்கும் நாள்</Label>
                  <Select value={recurrence || undefined} onValueChange={setRecurrence}>
                    <SelectTrigger className="h-11" aria-label="Monthly day"><SelectValue placeholder="Choose" /></SelectTrigger>
                    <SelectContent>{RECURRENCE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.icon} {o.en} · {o.ta}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              )}
              {action === 'delete' && (
                <p className="text-sm">Their donations stay in Donations and reports under their names, and their reminders stop. An Admin can restore them from Settings → Deleted sponsors.</p>
              )}
              {busy && <p className="text-sm text-muted-foreground">Working… {progress} / {items.length}</p>}
              <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
                <Button variant="outline" className="h-11" disabled={busy} onClick={close}>{ACTION_LABELS.cancel}</Button>
                <Button className="h-11" variant={action === 'delete' ? 'destructive' : 'default'} disabled={busy} onClick={confirm}>
                  {busy ? 'Working…' : `${action === 'delete' ? ACTION_LABELS.delete : action === 'move' ? ACTION_LABELS.move : 'Change'} (${items.length})`}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 min-w-0">
              <div className="flex items-center gap-2 text-sm"><CheckCircle2 className="h-4 w-4 text-success" />{results.filter((r) => r.ok).length} done</div>
              {notes.length > 0 && (
                <ul className="text-xs text-muted-foreground space-y-0.5">{notes.map((r) => <li key={r.id} className="break-words">{r.name}: {r.reason}</li>)}</ul>
              )}
              {failed.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-sm font-medium"><XCircle className="h-4 w-4 text-destructive" />Need details or failed ({failed.length})</div>
                  <ul className="divide-y divide-border rounded-lg border border-border">
                    {failed.map((r) => (
                      <li key={r.id} className="flex items-center gap-2 px-3 py-2">
                        <div className="min-w-0 flex-1 text-sm"><div className="font-medium break-words">{r.name}</div><div className="text-xs text-muted-foreground break-words">{r.reason}</div></div>
                        {action === 'move' && <Button size="sm" variant="outline" className="h-10" onClick={() => setSingle(r.id)}>Open</Button>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex justify-end"><Button className="h-11" onClick={close}>Done</Button></div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <MoveSponsorDialog
        target={single ? { from: kind, id: single } : null}
        onOpenChange={(o) => { if (!o) setSingle(null); }}
        onMoved={() => setResults((rs) => (rs || []).map((r) => (r.id === single ? { ...r, ok: true, reason: undefined } : r)))}
      />
    </>
  );
}

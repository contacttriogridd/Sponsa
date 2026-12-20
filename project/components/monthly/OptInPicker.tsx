'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { isOptedIn, standingOptIn, type OptInPlan } from '@/lib/opt-ins';
import { setMonthOptIn } from '@/lib/opt-ins-store';
import { monthName } from '@/lib/monthly-request';
import { entryAmount, sponsorEventsOf } from '@/lib/event-wishes';
import type { MonthlySponsor } from '@/lib/types';

/**
 * Opt sponsors in or out of one observance (or star days) for one month
 * (20 Dec 2026, C15 / C16). Each tick writes that month's row (lib/opt-ins);
 * the standing opt-in from the sponsor form is shown as "every month".
 */
export function OptInPicker({ open, onOpenChange, title, optKey, date, sponsors, plans, onChanged }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  optKey: string;
  date: string;
  sponsors: MonthlySponsor[];
  plans: OptInPlan[];
  onChanged: () => void;
}) {
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const month = `${date.slice(0, 7)}-01`;
  const list = useMemo(() => sponsors
    .filter((s) => s.status === 'active' && !s.deleted_at && !s.family_of)
    .filter((s) => !query.trim() || s.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name)), [sponsors, query]);

  async function toggle(s: MonthlySponsor, on: boolean) {
    setBusy(s.id);
    const entry = sponsorEventsOf(s).find((e) => e.event_key === optKey);
    const err = await setMonthOptIn(s.id, optKey, date, on, plans, entry ? entryAmount(entry, s) : s.monthly_amount);
    setBusy(null);
    if (err) toast.error(err); else onChanged();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="break-words">{title}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">Tick who gives in {monthName(month, 'en')} · {monthName(month, 'ta')}. Changes apply to this month only.</p>
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name" aria-label="Search sponsors" />
        <ul className="space-y-1">
          {list.map((s) => {
            const on = isOptedIn(s, optKey, date, plans);
            return (
              <li key={s.id}>
                <label className="flex items-start gap-3 rounded-lg border border-border px-3 py-2 text-sm cursor-pointer hover:bg-muted/50">
                  <Checkbox checked={on} disabled={busy === s.id} onCheckedChange={(v) => toggle(s, v === true)} className="mt-0.5" />
                  <span className="min-w-0 flex-1 break-words">
                    {s.name}
                    {standingOptIn(s, optKey, plans) && <span className="block text-xs text-muted-foreground">Every month (sponsor form) · ஒவ்வொரு மாதமும்</span>}
                  </span>
                </label>
              </li>
            );
          })}
          {list.length === 0 && <li className="py-3 text-center text-sm text-muted-foreground">No active monthly sponsors.</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

'use client';

import { Users } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { openSponsorDrawer } from '@/lib/drawer-store';
import type { CategoryGroup } from '@/lib/sponsor-categories';

const TA: Record<string, string> = {
  birthday: 'பிறந்தநாள்',
  child_birthday: 'குழந்தை பிறந்தநாள்',
  wedding_anniversary: 'திருமண நாள்',
  death_anniversary: 'நினைவு நாள்',
  other: 'மற்ற நிகழ்வுகள்',
};

/**
 * Sponsors by category and by person (16 Dec 2026, C2): each category's count
 * and every person's name under it (tap a name to open the sponsor).
 */
export function SponsorCategoryBreakdown({ groups, total, note }: { groups: CategoryGroup[]; total?: number; note?: string }) {
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start gap-3 mb-3">
        <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0"><Users className="h-5 w-5" /></div>
        <div>
          <h2 className="font-semibold">Sponsors by category{total != null ? ` · ${total} sponsors` : ''}</h2>
          <p className="text-sm text-muted-foreground break-words">வகை வாரியாக நன்கொடையாளர்கள் — every person under each category.{note ? ` ${note}` : ''}</p>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {groups.map((g) => (
          <div key={g.key} className="rounded-xl border border-border p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium">{g.label} · {TA[g.key]}</h3>
              <span className="rounded-full bg-primary/10 text-primary px-2 py-0.5 text-xs font-semibold">{g.people.length}</span>
            </div>
            {g.people.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">No one yet.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {g.people.map((p) => (
                  <li key={`${p.sponsorId}-${p.name}`} className="break-words">
                    <button type="button" className="hover:text-primary text-left" onClick={() => openSponsorDrawer(p.sponsorId)}>
                      {p.name}
                      {p.name !== p.sponsorName && <span className="text-xs text-muted-foreground">{p.relation ? ` — ${p.relation} of ${p.sponsorName}` : ` — ${p.sponsorName}`}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}

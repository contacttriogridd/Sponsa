'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { festivalsDueSoon, type FestivalOccurrence } from '@/lib/festival';
import { loadFestivalData } from '@/lib/festival-store';

const when = (n: number) => (n === 0 ? 'Today · இன்று' : n === 1 ? 'Tomorrow · நாளை' : `In ${n} days · ${n} நாட்களில்`);

/** Dashboard: festivals from 3 days before (IST), with a "Send wishes" button. Hidden when none are due. */
export function FestivalDueCard() {
  const [due, setDue] = useState<FestivalOccurrence[]>([]);
  useEffect(() => {
    loadFestivalData({ activeOnly: true }).then((d) => setDue(festivalsDueSoon(d.occurrences, 3))).catch(() => setDue([]));
  }, []);
  if (!due.length) return null;
  return (
    <div className="space-y-3">
      {due.map((o) => (
        <Card key={o.festival.id} className="p-4 border-2 border-primary/30 bg-primary/5 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0 text-2xl" aria-hidden>{o.festival.emoji || '🎊'}</div>
          <div className="flex-1 min-w-0">
            <div className="font-semibold break-words">{o.festival.name_en} · {o.festival.name_ta}</div>
            <div className="text-sm text-muted-foreground">{when(o.daysLeft!)} · பண்டிகை வாழ்த்துகள் அனுப்பவும்</div>
          </div>
          <Link href={`/festival-wishes?festival=${encodeURIComponent(o.festival.key)}`}><Button className="h-11 w-full sm:w-auto">Send wishes</Button></Link>
        </Card>
      ))}
    </div>
  );
}

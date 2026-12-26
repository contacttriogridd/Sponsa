'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, IndianRupee, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { RecordDonationDialog, type DonationPreset } from '@/components/shared/RecordDonationDialog';
import { SponsorWishDialog } from '@/components/shared/SponsorWishDialog';
import { MonthlyRequestPreview } from '@/components/monthly/MonthlyRequestPreview';
import { useAuth } from '@/lib/auth-context';
import { amountLabel } from '@/lib/amount';
import { formatDate } from '@/lib/constants';
import { displayPhone } from '@/lib/phone';
import { monthName } from '@/lib/monthly-request';
import { supabase } from '@/lib/supabase/client';
import { notGivenForMonth, type NotGivenRow } from '@/lib/not-given';
import type { DonorDonation, MonthlyLinks } from '@/lib/donors';
import type { SponsorMonthRow } from '@/lib/monthly-dues';
import { loadMonthRequests, type RequestSponsor } from '@/lib/monthly-requests-store';
import type { RequestStatus } from '@/lib/monthly-requests';
import { openMonthlySponsorDrawer } from '@/lib/drawer-store';
import type { SpecialOccasion, Sponsor } from '@/lib/types';
import { cn } from '@/lib/utils';

/**
 * Donations → "Sponsors who have not given" (20 Dec 2026, C13): for the chosen
 * month, every sponsor with no donation in the month whose monthly plan is
 * unpaid, or who has an occasion in the month (lib/not-given). Each row: name,
 * phone, expected amount, due date, Send and Record donation.
 */
export function NotGivenList({ month, monthlyRows, donations, links, onChanged, className }: {
  month: string;
  monthlyRows: SponsorMonthRow[];
  donations: DonorDonation[];
  links: MonthlyLinks;
  onChanged?: () => void;
  className?: string;
}) {
  const { appUser } = useAuth();
  const canAct = appUser?.role === 'admin' || appUser?.role === 'collector';
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [occasions, setOccasions] = useState<SpecialOccasion[]>([]);
  const [requesting, setRequesting] = useState<RequestStatus<RequestSponsor> | null>(null);
  const [wishing, setWishing] = useState<{ sponsor: Sponsor; occasion: SpecialOccasion | null; date: string | null } | null>(null);
  const [recording, setRecording] = useState<DonationPreset | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [s, o] = await Promise.all([
      supabase.from('sponsors').select('*').is('deleted_at', null),
      supabase.from('special_occasions').select('*'),
    ]);
    setSponsors((s.data || []) as Sponsor[]);
    setOccasions((o.data || []) as SpecialOccasion[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => notGivenForMonth({ month, monthlyRows, sponsors, occasions, donations, links }), [month, monthlyRows, sponsors, occasions, donations, links]);

  async function send(r: NotGivenRow) {
    if (r.kind === 'regular') {
      const sponsor = sponsors.find((s) => s.id === r.id);
      if (sponsor) setWishing({ sponsor, occasion: occasions.find((o) => o.id === r.occasionId) || null, date: r.dueDate });
      return;
    }
    setBusy(r.id);
    const { rows: requests } = await loadMonthRequests(month);
    setBusy(null);
    const req = requests.find((x) => x.sponsor.id === r.id);
    if (req) setRequesting(req); else toast.error(`${r.name}: no monthly request for ${monthName(month, 'en')}.`);
  }

  function record(r: NotGivenRow) {
    if (r.kind === 'monthly') setRecording({ sponsorType: 'monthly', sponsorId: r.id, sponsorName: r.name, category: 'Monthly', occasionDate: month });
    else setRecording({ sponsorType: 'regular', sponsorId: r.id, sponsorName: r.name, occasionDate: r.dueDate || undefined, occasionId: r.occasionId });
  }

  return (
    <Card className={cn('p-4 sm:p-5', className)}>
      <h2 className="font-semibold break-words">Sponsors who have not given · நன்கொடை அளிக்காதவர்கள் ({rows.length})</h2>
      <p className="text-sm text-muted-foreground mb-3 break-words">
        No donation in {monthName(month, 'en')} · {monthName(month, 'ta')}, with a monthly plan unpaid or an occasion in the month.
      </p>
      {rows.length === 0 ? (
        <div className="py-4 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-success" />Everyone expected this month has given.
        </div>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={`${r.kind}-${r.id}`} className="p-3 rounded-xl border border-border space-y-2">
              <div className="min-w-0">
                {r.kind === 'monthly' ? (
                  <button type="button" className="font-medium hover:text-primary text-left break-words" onClick={() => openMonthlySponsorDrawer(r.id)}>{r.name}</button>
                ) : (
                  <Link href={`/sponsors/${r.id}`} className="font-medium hover:text-primary break-words">{r.name}</Link>
                )}
                <div className="text-xs text-muted-foreground mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                  <span>{r.phone ? displayPhone(r.phone) : 'No phone number'}</span>
                  <span>Expected: {amountLabel(r.expected)}</span>
                  <span>Due: {r.dueDate ? formatDate(r.dueDate) : 'Not set · குறிப்பிடப்படவில்லை'}</span>
                  <span className="break-words">{r.reason}</span>
                </div>
              </div>
              {canAct && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => send(r)} disabled={busy === r.id || !r.phone}><MessageCircle className="h-4 w-4 mr-1.5" />{busy === r.id ? 'Opening…' : 'Send'}</Button>
                  <Button size="sm" variant="outline" onClick={() => record(r)}><IndianRupee className="h-4 w-4 mr-1" />Record donation</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <MonthlyRequestPreview row={requesting} month={month} open={!!requesting} onOpenChange={(o) => !o && setRequesting(null)} onChanged={onChanged} />
      {wishing && (
        <SponsorWishDialog sponsor={wishing.sponsor} occasion={wishing.occasion} occasionDate={wishing.date} open={!!wishing} onOpenChange={(o) => { if (!o) setWishing(null); }} />
      )}
      {recording && (
        <RecordDonationDialog open={!!recording} onOpenChange={(o) => { if (!o) setRecording(null); }} preset={recording} onSaved={() => { setRecording(null); onChanged?.(); }} />
      )}
    </Card>
  );
}

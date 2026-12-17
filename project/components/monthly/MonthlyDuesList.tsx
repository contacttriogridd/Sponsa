'use client';

import { useState } from 'react';
import { CheckCircle2, IndianRupee, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { RecordDonationDialog, type DonationPreset } from '@/components/shared/RecordDonationDialog';
import { MonthlyRequestPreview } from '@/components/monthly/MonthlyRequestPreview';
import { useAuth } from '@/lib/auth-context';
import { amountLabel } from '@/lib/amount';
import { formatCurrency } from '@/lib/constants';
import { displayPhone } from '@/lib/phone';
import { monthName } from '@/lib/monthly-request';
import { MONTH_STATUS_LABELS, type SponsorMonthRow } from '@/lib/monthly-dues';
import { loadMonthRequests, type RequestSponsor } from '@/lib/monthly-requests-store';
import type { RequestStatus } from '@/lib/monthly-requests';
import { openMonthlySponsorDrawer } from '@/lib/drawer-store';
import { cn } from '@/lib/utils';

const STATUS_TONE = { paid: 'text-success', partly_paid: 'text-warning', unpaid: 'text-destructive', not_set: 'text-muted-foreground' } as const;

/**
 * Monthly dues (16–17 Dec 2026, C9 / C11): every monthly sponsor not fully
 * paid for the month, from the same calculation as the per-sponsor table
 * (lib/monthly-dues), with Send (this month's request message) and Record
 * donation. Used on the Monthly Sponsors page and in the Donations section.
 */
export function MonthlyDuesList({ rows, month, onChanged, className }: { rows: SponsorMonthRow[]; month: string; onChanged?: () => void; className?: string }) {
  const { appUser } = useAuth();
  const canAct = appUser?.role === 'admin' || appUser?.role === 'collector';
  const [requesting, setRequesting] = useState<RequestStatus<RequestSponsor> | null>(null);
  const [recording, setRecording] = useState<DonationPreset | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function send(r: SponsorMonthRow) {
    setBusy(r.sponsor.id);
    const { rows: requests } = await loadMonthRequests(month);
    setBusy(null);
    const req = requests.find((x) => x.sponsor.id === r.sponsor.id);
    if (req) setRequesting(req); else toast.error(`${r.sponsor.name}: no monthly request for ${monthName(month, 'en')}.`);
  }

  return (
    <Card className={cn('p-4 sm:p-5', className)}>
      <h2 className="font-semibold">Dues · நிலுவைகள் ({rows.length})</h2>
      <p className="text-sm text-muted-foreground mb-3 break-words">Monthly sponsors not fully paid for {monthName(month, 'en')} · {monthName(month, 'ta')}.</p>
      {rows.length === 0 ? (
        <div className="py-4 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-success" />No dues for this month.
        </div>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.sponsor.id} className="p-3 rounded-xl border border-border space-y-2">
              <div className="min-w-0">
                <button type="button" className="font-medium hover:text-primary text-left break-words" onClick={() => openMonthlySponsorDrawer(r.sponsor.id)}>{r.sponsor.name}</button>
                <div className="text-xs text-muted-foreground mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                  <span>{r.sponsor.phone ? displayPhone(r.sponsor.phone) : 'No phone number'}</span>
                  <span>{amountLabel(r.amount)}</span>
                  <span>Due month: {monthName(month, 'en')}</span>
                  <span className={STATUS_TONE[r.status]}>{MONTH_STATUS_LABELS[r.status]}{r.status === 'partly_paid' ? ` · ${formatCurrency(r.receivedThisMonth)} received` : ''}</span>
                </div>
              </div>
              {canAct && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => send(r)} disabled={busy === r.sponsor.id || !r.sponsor.phone}><MessageCircle className="h-4 w-4 mr-1.5" />{busy === r.sponsor.id ? 'Opening…' : 'Send'}</Button>
                  <Button size="sm" variant="outline" onClick={() => setRecording({ sponsorType: 'monthly', sponsorId: r.sponsor.id, sponsorName: r.sponsor.name, category: 'Monthly', occasionDate: month })}><IndianRupee className="h-4 w-4 mr-1" />Record donation</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <MonthlyRequestPreview row={requesting} month={month} open={!!requesting} onOpenChange={(o) => !o && setRequesting(null)} onChanged={onChanged} />
      {recording && (
        <RecordDonationDialog open={!!recording} onOpenChange={(o) => { if (!o) setRecording(null); }} preset={recording} onSaved={() => { setRecording(null); onChanged?.(); }} />
      )}
    </Card>
  );
}

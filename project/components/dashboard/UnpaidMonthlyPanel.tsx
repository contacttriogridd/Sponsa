'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Wallet } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { amountLabel } from '@/lib/amount';
import { displayPhone } from '@/lib/phone';
import { formatStarDate, monthKey, todayIst } from '@/lib/monthly-sponsors';
import { monthName } from '@/lib/monthly-request';
import { sponsorMonthRows, unpaidForMonth } from '@/lib/monthly-dues';
import { loadMonthlyDues, type MonthlyDuesData } from '@/lib/monthly-dues-store';
import { openMonthlySponsorDrawer, useDrawerDataChanged } from '@/lib/drawer-store';
import { cn } from '@/lib/utils';

/**
 * Dashboard (16 Dec 2026, C3): every monthly sponsor who has not paid for the
 * current month, with full name, phone, monthly amount and due date.
 * Monthly sponsors only.
 */
export function UnpaidMonthlyPanel() {
  const today = todayIst();
  const month = monthKey(today);
  const [data, setData] = useState<MonthlyDuesData | null>(null);
  const load = useCallback(() => { loadMonthlyDues(month).then(setData).catch(() => setData({ sponsors: [], payments: [], donations: [], events: [] })); }, [month]);
  useEffect(() => { load(); }, [load]);
  useDrawerDataChanged(load);

  const unpaid = useMemo(() => (data ? unpaidForMonth(sponsorMonthRows(data.sponsors, data.payments, data.donations, data.events, month)) : []), [data, month]);

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-destructive/10 text-destructive flex items-center justify-center shrink-0"><Wallet className="h-5 w-5" /></div>
          <div>
            <h2 className="font-semibold">Not paid this month ({data ? unpaid.length : '…'})</h2>
            <p className="text-sm text-muted-foreground break-words">இந்த மாதம் செலுத்தாதவர்கள் — monthly sponsors, {monthName(month, 'en')}.</p>
          </div>
        </div>
        <Link href="/monthly-sponsors" className="text-sm text-primary hover:underline shrink-0">Monthly Sponsors</Link>
      </div>
      {!data && <div className="py-4 text-center text-sm text-muted-foreground">Loading…</div>}
      {data && unpaid.length === 0 && (
        <div className="py-4 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-success" />Every monthly sponsor has paid this month.
        </div>
      )}
      {unpaid.length > 0 && (
        <div className="overflow-x-auto -mx-1">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border">
                <th className="py-2 px-1 font-medium">Name · பெயர்</th>
                <th className="py-2 px-1 font-medium">Phone · தொலைபேசி</th>
                <th className="py-2 px-1 font-medium text-right">Monthly amount · மாதத் தொகை</th>
                <th className="py-2 px-1 font-medium">Due date · செலுத்த வேண்டிய நாள்</th>
              </tr>
            </thead>
            <tbody>
              {unpaid.map((r) => (
                <tr key={r.sponsor.id} className="border-b border-border/60 last:border-0 align-top">
                  <td className="py-2 px-1"><button type="button" className="font-medium hover:text-primary text-left break-words" onClick={() => openMonthlySponsorDrawer(r.sponsor.id)}>{r.sponsor.name}</button></td>
                  <td className="py-2 px-1 whitespace-nowrap">{r.sponsor.phone ? displayPhone(r.sponsor.phone) : 'No phone number'}</td>
                  <td className={cn('py-2 px-1 text-right', r.amount == null && 'text-xs text-muted-foreground')}>{amountLabel(r.amount)}</td>
                  <td className={cn('py-2 px-1 whitespace-nowrap', r.dueDate && r.dueDate < today && 'text-destructive')}>{r.dueDate ? formatStarDate(r.dueDate) : 'Not set · குறிப்பிடப்படவில்லை'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

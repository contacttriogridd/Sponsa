'use client';

import { Card } from '@/components/ui/card';
import { amountLabel } from '@/lib/amount';
import { formatCurrency } from '@/lib/constants';
import { MONTH_STATUS_LABELS, type SponsorMonthRow } from '@/lib/monthly-dues';
import { openMonthlySponsorDrawer } from '@/lib/drawer-store';
import { cn } from '@/lib/utils';

const STATUS_TONE = { paid: 'text-success', partly_paid: 'text-warning', unpaid: 'text-destructive', not_set: 'text-muted-foreground' } as const;

/**
 * Monthly Sponsors page (16 Dec 2026, C8): one row per active monthly sponsor
 * with the monthly amount, this month's status (paid / partly paid / unpaid / not set), received this year and
 * balance due for the month, plus the totals.
 */
export function MonthlySponsorTable({ rows, monthLabel }: { rows: SponsorMonthRow[]; monthLabel: string }) {
  const sum = (f: (r: SponsorMonthRow) => number | null) => rows.reduce((a, r) => a + (f(r) ?? 0), 0);
  return (
    <Card className="p-4 sm:p-5">
      <h2 className="font-semibold">Per-sponsor calculation · {monthLabel}</h2>
      <p className="text-sm text-muted-foreground mb-3">ஒவ்வொரு நன்கொடையாளரின் கணக்கு — amount, this month&apos;s status, received this year and balance due.</p>
      {rows.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">No active monthly sponsors.</p>
      ) : (
        <div className="overflow-x-auto -mx-1">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border">
                <th className="py-2 px-1 font-medium">Name · பெயர்</th>
                <th className="py-2 px-1 font-medium text-right">Monthly amount · மாதத் தொகை</th>
                <th className="py-2 px-1 font-medium">This month · இந்த மாதம்</th>
                <th className="py-2 px-1 font-medium text-right">Received this year · இந்த ஆண்டு பெற்றது</th>
                <th className="py-2 px-1 font-medium text-right">Balance due · நிலுவை</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.sponsor.id} className="border-b border-border/60 last:border-0 align-top">
                  <td className="py-2 px-1"><button type="button" className="font-medium hover:text-primary text-left break-words" onClick={() => openMonthlySponsorDrawer(r.sponsor.id)}>{r.sponsor.name}</button></td>
                  <td className={cn('py-2 px-1 text-right', r.amount == null && 'text-xs text-muted-foreground')}>{amountLabel(r.amount)}</td>
                  <td className={cn('py-2 px-1 text-xs', STATUS_TONE[r.status])}>{MONTH_STATUS_LABELS[r.status]}</td>
                  <td className="py-2 px-1 text-right">{formatCurrency(r.receivedThisYear)}</td>
                  <td className={cn('py-2 px-1 text-right', r.balanceDue == null && 'text-xs text-muted-foreground')}>{r.balanceDue == null ? amountLabel(null) : formatCurrency(r.balanceDue)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-border font-semibold">
                <td className="py-2 px-1">Total · மொத்தம் ({rows.length})</td>
                <td className="py-2 px-1 text-right">{formatCurrency(sum((r) => r.amount))}</td>
                <td className="py-2 px-1 text-xs font-normal text-muted-foreground">
                  {rows.filter((r) => r.status === 'paid').length} paid · {rows.filter((r) => r.status === 'partly_paid').length} partly paid · {rows.filter((r) => r.status === 'unpaid').length} unpaid · {rows.filter((r) => r.status === 'not_set').length} not set
                </td>
                <td className="py-2 px-1 text-right">{formatCurrency(sum((r) => r.receivedThisYear))}</td>
                <td className="py-2 px-1 text-right">{formatCurrency(sum((r) => r.balanceDue))}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Card>
  );
}

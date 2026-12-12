'use client';

import { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase/client';
import { useAuth } from '@/lib/auth-context';
import { formatCurrency } from '@/lib/constants';
import { todayIst } from '@/lib/monthly-sponsors';
import {
  byMember, byMonth, byReasonMaster, byRelation, bySponsor, filterReport, monthTitle, receivedBetween, tableCsvRows, unpaidMonthly,
  type ReportDonation, type ReportFilter, type ReportMember, type ReportTable, type UnpaidSponsor,
} from '@/lib/reports';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { relationshipLabel } from '@/lib/festival';
import { useDonationMasters } from '@/lib/donation-masters-store';
import { downloadCsv, saveBlob } from '@/lib/export-download';
import { reportTablesXlsx } from '@/lib/export-xlsx';
import { buildWhatsAppUrl } from '@/lib/whatsapp';
import { openMonthlySponsorDrawer } from '@/lib/drawer-store';
import { cn } from '@/lib/utils';

type Tab = 'month' | 'reason' | 'sponsor' | 'member' | 'relation' | 'unpaid';
const TABS: { key: Tab; label: string }[] = [
  { key: 'month', label: 'By month' }, { key: 'reason', label: 'By reason' }, { key: 'sponsor', label: 'By family head' },
  { key: 'member', label: 'By member' }, { key: 'relation', label: 'By relation' }, { key: 'unpaid', label: 'Unpaid monthly' },
];
const ALL = 'all';

const lastDay = (ym: string) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const cellText = (v: unknown, money: boolean) => (money && typeof v === 'number' ? formatCurrency(v) : String(v ?? ''));

/** Reports: donations by month / type / sponsor for a period, and monthly sponsors not paid for a month; Excel and CSV. */
export function DonationAnalysisCard() {
  const { appUser } = useAuth();
  const today = todayIst();
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01`);
  const [to, setTo] = useState(today.slice(0, 7));
  const [month, setMonth] = useState(today.slice(0, 7));
  const [tab, setTab] = useState<Tab>('month');
  const [donations, setDonations] = useState<ReportDonation[] | null>(null);
  const [monthly, setMonthly] = useState<UnpaidSponsor[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [members, setMembers] = useState<Map<string, ReportMember>>(new Map());
  const [filter, setFilter] = useState<ReportFilter>({});
  const { all: reasons, relations } = useDonationMasters();

  useEffect(() => {
    (async () => {
      const [d, m, s, fm, mfm] = await Promise.all([
        supabase.from('donations').select('*'),
        supabase.from('monthly_sponsors').select('id, name, phone, monthly_amount, payment_day, start_date, status, deleted_at'),
        supabase.from('sponsors').select('id, full_name, preferred_name'),
        supabase.from('family_members').select('id, full_name, relationship, sponsor_id'),
        supabase.from('monthly_family_members').select('id, name, relationship, relationship_other, monthly_sponsor_id'),
      ]);
      setMembers(new Map([
        ...((fm.data || []) as { id: string; full_name: string; relationship: string; sponsor_id: string }[]).map((x) => [x.id, { name: x.full_name, relation: x.relationship, headId: x.sponsor_id }] as [string, ReportMember]),
        ...((mfm.data || []) as { id: string; name: string; relationship: string; relationship_other: string | null; monthly_sponsor_id: string }[]).map((x) => [x.id, { name: x.name, relation: relationshipLabel(x), headId: x.monthly_sponsor_id }] as [string, ReportMember]),
      ]));
      setDonations((d.data || []) as ReportDonation[]);
      setMonthly((m.data || []) as UnpaidSponsor[]);
      setNames(new Map([
        ...((s.data || []) as { id: string; full_name: string; preferred_name?: string | null }[]).map((x) => [x.id, x.preferred_name?.trim() || x.full_name] as [string, string]),
        ...((m.data || []) as UnpaidSponsor[]).map((x) => [x.id, x.name] as [string, string]),
      ]));
    })();
  }, []);

  const period = useMemo(() => (from <= to ? { from: `${from}-01`, to: lastDay(to) } : { from: `${to}-01`, to: lastDay(from) }), [from, to]);
  const inPeriod = useMemo(() => receivedBetween(donations || [], period.from, period.to), [donations, period]);
  const received = useMemo(() => filterReport(inPeriod, filter, names, members), [inPeriod, filter, names, members]);
  // Family heads and members who have donations in the period, for the filters.
  const headOptions = useMemo(() => {
    const ids = Array.from(new Set(inPeriod.map((d) => d.monthly_sponsor_id || d.sponsor_id).filter(Boolean) as string[]));
    return ids.map((id) => ({ id, name: names.get(id) || 'Sponsor' })).sort((a, b) => a.name.localeCompare(b.name));
  }, [inPeriod, names]);
  const memberOptions = useMemo(() => Array.from(members.entries())
    .filter(([, m]) => !filter.head || m.headId === filter.head)
    .map(([id, m]) => ({ id, label: `${m.name} (${m.relation}) · ${names.get(m.headId) || ''}` }))
    .sort((a, b) => a.label.localeCompare(b.label)), [members, names, filter.head]);
  const tables = useMemo(() => ({
    month: byMonth(received, period.from.slice(0, 7), period.to.slice(0, 7)),
    reason: byReasonMaster(received),
    sponsor: bySponsor(received, names),
    member: byMember(received, names, members),
    relation: byRelation(received, names, members),
    unpaid: unpaidMonthly(monthly, donations || [], month),
  }), [received, period, names, members, monthly, donations, month]);
  const filtered = !!(filter.head || filter.relation || filter.reason || filter.member);
  const setF = (k: keyof ReportFilter, v: string) => setFilter((f) => ({ ...f, [k]: v === ALL ? undefined : v, ...(k === 'head' ? { member: undefined } : {}) }));
  const current: ReportTable = tables[tab];
  const periodLabel = `${monthTitle(period.from.slice(0, 7))} – ${monthTitle(period.to.slice(0, 7))}`;
  const subtitle = tab === 'unpaid' ? monthTitle(month) : periodLabel;

  async function excel() {
    try {
      const buf = await reportTablesXlsx('VP TRUST — Donation report', `${periodLabel} · unpaid: ${monthTitle(month)} · received donations only${filtered ? ' · filtered' : ''}`, [tables.month, tables.reason, tables.sponsor, tables.member, tables.relation, tables.unpaid]);
      saveBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `VP-Trust-Report-${period.from.slice(0, 7)}-to-${period.to.slice(0, 7)}.xlsx`);
    } catch { toast.error('Could not make the Excel file.'); }
  }
  const csv = () => downloadCsv(tableCsvRows(current), `VP-Trust-${current.name.replace(/\s+/g, '-')}-${(tab === 'unpaid' ? month : `${period.from.slice(0, 7)}-to-${period.to.slice(0, 7)}`)}.csv`);

  const canExport = appUser?.role === 'admin' || appUser?.role === 'collector';

  return (
    <Card className="p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="font-semibold">Donation reports</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Received donations only · IST.</p>
        </div>
        {canExport && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={excel} disabled={!donations}><FileSpreadsheet className="h-4 w-4 mr-1.5" />Excel (all)</Button>
            <Button variant="outline" size="sm" onClick={csv} disabled={!donations}><Download className="h-4 w-4 mr-1.5" />CSV</Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-1 rounded-lg border border-border p-0.5 w-fit max-w-full" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
            className={cn('px-2.5 py-1 text-xs sm:text-sm rounded-md whitespace-nowrap', tab === t.key ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}>{t.label}</button>
        ))}
      </div>

      {tab === 'unpaid' ? (
        <div className="space-y-1.5 max-w-[12rem]">
          <Label htmlFor="unpaid-month">Month</Label>
          <Input id="unpaid-month" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 max-w-sm">
            <div className="space-y-1.5"><Label htmlFor="rep-from">From</Label><Input id="rep-from" type="month" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="rep-to">To</Label><Input id="rep-to" type="month" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <Select value={filter.head || ALL} onValueChange={(v) => setF('head', v)}>
              <SelectTrigger aria-label="Family head"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={ALL}>All family heads</SelectItem>{headOptions.map((h) => <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={filter.member || ALL} onValueChange={(v) => setF('member', v)}>
              <SelectTrigger aria-label="Family member"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={ALL}>All members</SelectItem>{memberOptions.map((m) => <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={filter.relation || ALL} onValueChange={(v) => setF('relation', v)}>
              <SelectTrigger aria-label="Relation"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All relations</SelectItem>
                {['Self', 'Whole family', ...relations.filter((r) => r.key !== 'self').map((r) => r.name_en), 'Other name'].map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={filter.reason || ALL} onValueChange={(v) => setF('reason', v)}>
              <SelectTrigger aria-label="Reason"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={ALL}>All reasons</SelectItem>{reasons.map((r) => <SelectItem key={r.key} value={r.key}>{r.icon} {r.name_en}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {filtered && <Button variant="ghost" size="sm" className="px-2" onClick={() => setFilter({})}>Clear filters</Button>}
        </div>
      )}

      {!donations ? <div className="h-24 rounded-xl bg-muted animate-pulse" /> : (
        <div className="overflow-x-auto -mx-1">
          <p className="text-xs text-muted-foreground px-1 mb-1">{current.name} · {subtitle}</p>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                {current.columns.map((c, i) => <th key={c} className={cn('px-1 py-1.5 font-medium', current.money.includes(i) || i > 0 && typeof current.rows[0]?.[i] === 'number' ? 'text-right' : '')}>{c}</th>)}
                {tab === 'unpaid' && <th className="px-1 py-1.5" aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {current.rows.map((r, ri) => (
                <tr key={ri} className="border-b border-border/60">
                  {r.map((v, i) => (
                    <td key={i} className={cn('px-1 py-1.5 align-top break-words', typeof v === 'number' ? 'text-right tabular-nums' : '', i === 0 && 'font-medium')}>
                      {tab === 'unpaid' && i === 0
                        ? <button type="button" className="hover:text-primary text-left" onClick={() => openMonthlySponsorDrawer(tables.unpaid.sponsors[ri].id)}>{cellText(v, false)}</button>
                        : cellText(v, current.money.includes(i))}
                    </td>
                  ))}
                  {tab === 'unpaid' && (
                    <td className="px-1 py-1.5 text-right">
                      {tables.unpaid.sponsors[ri].phone && (
                        <a className="inline-flex text-success" aria-label={`WhatsApp ${tables.unpaid.sponsors[ri].name}`} target="_blank" rel="noopener noreferrer"
                          href={buildWhatsAppUrl(tables.unpaid.sponsors[ri].phone, '') || undefined}><MessageCircle className="h-4 w-4" /></a>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {current.rows.length === 0 && <tr><td colSpan={current.columns.length + 1} className="py-6 text-center text-muted-foreground">{tab === 'unpaid' ? 'Every active monthly sponsor has paid for this month.' : 'No donations in this period.'}</td></tr>}
            </tbody>
            {current.total && current.rows.length > 0 && (
              <tfoot>
                <tr className="font-semibold">
                  {current.total.map((v, i) => <td key={i} className={cn('px-1 py-1.5', typeof v === 'number' ? 'text-right tabular-nums' : '')}>{cellText(v, current.money.includes(i))}</td>)}
                  {tab === 'unpaid' && <td />}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </Card>
  );
}

'use client';

import { beneficiaryLabel, reasonLabel } from '@/lib/donation-purpose';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Download, BarChart3, Users, Gift, HandHeart } from 'lucide-react';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase/client';
import { formatCurrency, formatDate } from '@/lib/constants';
import { DonationAnalysisCard } from '@/components/reports/DonationAnalysisCard';
import { MonthlySponsorsReport } from '@/components/monthly/MonthlySponsorsReport';
import { CATEGORY_META, categoryOf, sumDonations, totalsByCategory } from '@/lib/donations';
import { donorStats, monthlyLinksOf, totalsByDonor, type DonorDonation } from '@/lib/donors';
import { selectAll } from '@/lib/select-all';
import { useAuth } from '@/lib/auth-context';
import { ReconciliationCard } from '@/components/reports/ReconciliationCard';
import { downloadCsv } from '@/lib/export-download';
import { ddmmyyyy, exportPhone, plainAmount } from '@/lib/export';
import { MonthlyReportDownload } from '@/components/shared/MonthlyReportDownload';
import { SPONSORSHIP_STATUS_LABELS, normalizeDonationType } from '@/lib/constants';

import { todayIst } from '@/lib/monthly-sponsors';
import { AMOUNT_NOT_SET, AMOUNT_NOT_SET_EN, amountLabel } from '@/lib/amount';

interface ReportData {
  totalSponsors: number;
  activeSponsors: number;
  totalDonations: number;
  /** 20 Dec 2026 (C22): distinct donors (one person giving for family members is one donor). */
  totalDonors: number;
  monthDonors: number;
  monthDonations: number;
  totalAmount: number;
  totalPeople: number;
  monthlyAmount: number;
  yearlyAmount: number;
  confirmedRequests: number;
  completedRequests: number;
  declinedRequests: number;
  byCategory: ReturnType<typeof totalsByCategory>;
}


export default function ReportsPage() {
  const { appUser } = useAuth();
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      // IST calendar dates (a local-midnight Date turned into UTC started the month a day early).
      const today = todayIst();
      const monthStart = `${today.slice(0, 7)}-01`;
      const yearStart = `${today.slice(0, 4)}-01-01`;

      const [sponsors, donations, requests, monthly] = await Promise.all([
        supabase.from('sponsors').select('id,status').is('deleted_at', null),
        selectAll((from, to) => supabase.from('donations').select('*').order('id').range(from, to)),
        supabase.from('sponsorship_requests').select('status'),
        supabase.from('monthly_sponsors').select('id, sponsor_id'),
      ]);

      const allSponsors = sponsors.data || [];
      const allDonations = (donations.data || []) as (DonorDonation & { amount: number; people_helped: number; donation_date: string })[];
      const links = monthlyLinksOf((monthly.error ? [] : monthly.data || []) as { id: string; sponsor_id: string | null }[]);
      const thisMonth = donorStats(allDonations.filter((d) => d.donation_date >= monthStart && d.donation_date <= today), links);
      const allRequests = requests.data || [];

      setReport({
        totalSponsors: allSponsors.length,
        activeSponsors: allSponsors.filter((s) => s.status === 'active').length,
        totalDonations: allDonations.length,
        totalDonors: donorStats(allDonations, links).donors,
        monthDonors: thisMonth.donors,
        monthDonations: thisMonth.donations,
        totalAmount: sumDonations(allDonations),
        totalPeople: allDonations.reduce((a, d) => a + Number(d.people_helped || 0), 0),
        monthlyAmount: sumDonations(allDonations.filter((d) => d.donation_date >= monthStart && d.donation_date <= today)),
        yearlyAmount: sumDonations(allDonations.filter((d) => d.donation_date >= yearStart && d.donation_date <= today)),
        byCategory: totalsByCategory(allDonations),
        confirmedRequests: allRequests.filter((r) => r.status === 'confirmed').length,
        completedRequests: allRequests.filter((r) => r.status === 'completed').length,
        declinedRequests: allRequests.filter((r) => r.status === 'declined').length,
      });
      setLoading(false);
    })();
  }, []);

  // Explicit columns, dates as DD-MM-YYYY, amounts as plain numbers, phones as +91 text, UTF-8 BOM.
  async function exportSponsors() {
    const { data } = await supabase.from('sponsors').select('*').is('deleted_at', null).order('full_name');
    // As the donor, including a linked monthly sponsor's donations (C22).
    const [{ data: dons }, { data: ms }] = await Promise.all([
      selectAll((from, to) => supabase.from('donations').select('*').or('sponsor_id.not.is.null,monthly_sponsor_id.not.is.null').order('id').range(from, to)),
      supabase.from('monthly_sponsors').select('id, sponsor_id'),
    ]);
    const totals = totalsByDonor(dons as DonorDonation[], monthlyLinksOf((ms || []) as { id: string; sponsor_id: string | null }[]));
    downloadCsv([
      ['Name', 'Mobile (WhatsApp)', 'Alternate mobile', 'Email', 'City', 'Category', 'Status', 'Total Donations (₹)', 'Created On'],
      ...(data || []).map((x: any) => [x.full_name, exportPhone(x.whatsapp), exportPhone(x.phone), x.email, x.city, x.sponsor_category, x.status, totals.get(x.id) || 0, ddmmyyyy(x.created_at)]),
    ], 'sponsors.csv');
  }

  async function exportDonations() {
    let { data, error } = await supabase
      .from('donations')
      .select('*, sponsors(full_name, phone, whatsapp), monthly_sponsors(name, phone)')
      .order('donation_date', { ascending: false });
    if (error) {
      // Before migration 00018 there is no monthly sponsor link.
      ({ data } = await supabase.from('donations').select('*, sponsors(full_name, phone, whatsapp)').order('donation_date', { ascending: false }));
    }
    downloadCsv([
      ['Donation Date', 'Sponsor Name', 'In the name of', 'Reason / Occasion', 'Phone', 'Category', 'Donation Type', 'Monthly Sponsor', 'Occasion / Note', 'Amount (₹)', 'Payment Mode', 'Receipt No', 'People Helped'],
      ...(data || []).map((d: any) => [
        ddmmyyyy(d.donation_date), d.sponsors?.full_name || d.monthly_sponsors?.name || d.sponsor_name || 'Anonymous',
        beneficiaryLabel(d), reasonLabel(d),
        exportPhone(d.sponsors?.whatsapp || d.sponsors?.phone || d.monthly_sponsors?.phone), categoryOf(d), normalizeDonationType(d.type),
        d.sponsor_type === 'monthly' || d.monthly_sponsor_id ? 'Yes' : 'No', [d.occasion_name, d.notes].filter(Boolean).join(' — '),
        plainAmount(d.amount), d.payment_method, d.receipt_number, d.people_helped || 0,
      ]),
    ], 'donations.csv');
  }

  async function exportSponsorships() {
    const { data } = await supabase
      .from('sponsorship_requests')
      .select('*, sponsors(full_name), monthly_sponsors(name)')
      .order('created_at', { ascending: false });
    downloadCsv([
      ['Sponsor', 'Occasion', 'Special Date', 'Status', 'Category', 'Requested Amount (₹)', 'Requested On', 'Channel', 'Notes'],
      ...(data || []).map((r: any) => [
        r.sponsors?.full_name || r.monthly_sponsors?.name, r.occasion_name, ddmmyyyy(r.special_date), SPONSORSHIP_STATUS_LABELS[r.status] || r.status,
        r.category, r.requested_amount != null ? plainAmount(r.requested_amount) : AMOUNT_NOT_SET_EN, ddmmyyyy(r.request_sent_at || r.created_at), r.channel, r.notes,
      ]),
    ], 'sponsorships.csv');
  }

  async function exportOccasions() {
    const { data } = await supabase
      .from('special_occasions')
      .select('*, sponsors(full_name)')
      .order('occasion_date');
    downloadCsv([
      ['Sponsor', 'Person', 'Relationship', 'Occasion', 'Date', 'Repeats Yearly', 'Contact', 'Contact Phone', 'Active'],
      ...(data || []).map((o: any) => [
        o.sponsors?.full_name, o.person_name, o.relationship, o.occasion_name_en || o.occasion_type, ddmmyyyy(o.occasion_date),
        o.recurring_yearly ? 'Yes' : 'No', o.contact_name, exportPhone(o.contact_phone), o.active ? 'Yes' : 'No',
      ]),
    ], 'occasions.csv');
  }

  const metrics = report ? [
    { label: 'Total Sponsors', value: report.totalSponsors, sub: `${report.activeSponsors} active`, icon: Users, color: 'text-primary' },
    { label: 'Total Donations', value: report.totalDonations, sub: `All time · ${report.totalDonors} donors`, icon: Gift, color: 'text-success' },
    { label: 'Total Amount', value: formatCurrency(report.totalAmount), sub: 'All time', icon: BarChart3, color: 'text-warning' },
    { label: 'People Helped', value: report.totalPeople.toLocaleString(), sub: 'All time', icon: HandHeart, color: 'text-primary' },
    { label: 'This Month', value: formatCurrency(report.monthlyAmount), sub: `Sponsors given ${report.monthDonors} · ${report.monthDonations} donations`, icon: Gift, color: 'text-success' },
    { label: 'This Year', value: formatCurrency(report.yearlyAmount), sub: 'Donations', icon: BarChart3, color: 'text-warning' },
    { label: 'Confirmed', value: report.confirmedRequests, sub: 'Sponsorship requests', icon: HandHeart, color: 'text-primary' },
    { label: 'Completed', value: report.completedRequests, sub: 'Sponsorship requests', icon: HandHeart, color: 'text-success' },
  ] : [];

  const exports = [
    { label: 'Sponsor Report', desc: 'All sponsor profiles and contact details', fn: exportSponsors },
    { label: 'Donation Report', desc: 'All donations with type, amount and item details', fn: exportDonations },
    { label: 'Sponsorship Report', desc: 'All sponsorship requests and statuses', fn: exportSponsorships },
    { label: 'Occasion Report', desc: 'All special occasions and dates', fn: exportOccasions },
  ];

  return (
    <AppLayout>
      <div className="space-y-6">
        <div>
          <p className="text-sm text-muted-foreground">Analytics</p>
          <h1 className="text-2xl font-semibold mt-1">Reports</h1>
          <p className="text-sm text-muted-foreground mt-1">Understand your impact and export data.</p>
        </div>

        {loading ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <Card key={i} className="p-4 animate-pulse"><div className="h-8 bg-muted rounded" /></Card>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {metrics.map((m) => {
              const Icon = m.icon;
              return (
                <Card key={m.label} className="p-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-xs text-muted-foreground font-medium">{m.label}</p>
                      <p className="text-xl font-bold mt-1">{m.value}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">{m.sub}</p>
                    </div>
                    <div className={`p-2 rounded-lg bg-muted ${m.color}`}>
                      <Icon className="h-4 w-4" />
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        <Card className="p-5 space-y-3">
          <div>
            <h2 className="font-semibold">Monthly Donation Report</h2>
            <p className="text-sm text-muted-foreground mt-0.5">Every donation in the month with date, sponsor, phone, amount and thanks status, plus totals and a sponsor summary.</p>
          </div>
          <MonthlyReportDownload />
        </Card>

        {report && (
          <Card className="p-5">
            <h2 className="font-semibold">Donations by category</h2>
            <p className="text-sm text-muted-foreground mt-0.5">Every category adds up to the total — all figures come from the Donations list.</p>
            <div className="mt-3 divide-y divide-border rounded-xl border border-border text-sm">
              {report.byCategory.rows.map((r) => (
                <div key={r.category} className="flex items-center justify-between px-3 py-2">
                  <span>{CATEGORY_META[r.category].icon} {r.category} <span className="text-muted-foreground">· {CATEGORY_META[r.category].ta}</span></span>
                  <span className="tabular-nums"><span className="text-muted-foreground mr-3">{r.count}</span>{formatCurrency(r.amount)}</span>
                </div>
              ))}
              <div className="flex items-center justify-between px-3 py-2 font-semibold bg-muted/50">
                <span>Total</span>
                <span className="tabular-nums"><span className="text-muted-foreground mr-3 font-normal">{report.byCategory.count}</span>{formatCurrency(report.byCategory.total)}</span>
              </div>
            </div>
          </Card>
        )}

        {appUser?.role === 'admin' && <ReconciliationCard />}

        <DonationAnalysisCard />
        <MonthlySponsorsReport />

        <Card className="p-4 flex items-center justify-between gap-3">
          <div>
            <div className="font-medium">📨 Message Log</div>
            <div className="text-sm text-muted-foreground">Every wish, thank-you and admin message, with filters and CSV export</div>
          </div>
          <Link href="/message-log"><Button variant="outline" size="sm">Open</Button></Link>
        </Card>

        <div>
          <h2 className="font-semibold mb-3">Export Data</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            {exports.map((e) => (
              <Card key={e.label} className="p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="font-medium">{e.label}</div>
                  <div className="text-sm text-muted-foreground">{e.desc}</div>
                </div>
                <Button variant="outline" size="sm" onClick={e.fn}>
                  <Download className="h-4 w-4 mr-1.5" />CSV
                </Button>
              </Card>
            ))}
          </div>
        </div>
      </div>
    </AppLayout>
  );
}

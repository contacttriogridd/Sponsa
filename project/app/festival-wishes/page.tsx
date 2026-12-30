'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Ban, CalendarDays, MessageCircle, RotateCcw, Save, Search, Settings2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/lib/supabase/client';
import { useAuth } from '@/lib/auth-context';
import { getTodayIST } from '@/lib/dateHelpers';
import {
  DATE_STATUS_LABELS, LANGUAGE_LABELS, buildFestivalMessage, joinNames, unfilledPlaceholders,
  type FestivalCategory, type FestivalLanguage, type FestivalOccurrence, type FestivalTemplate,
} from '@/lib/festival';
import { loadFestivalData, type FestivalData } from '@/lib/festival-store';
import { logMessage, sendViaApi, subscribePending } from '@/lib/message-service';
import { formatSentAt } from '@/lib/messaging';
import { loadWishContext, type WishContext } from '@/lib/star-wish';
import { displayPhone, whatsappNumber } from '@/lib/phone';
import { buildWhatsAppUrl } from '@/lib/whatsapp';
import { openMonthlySponsorDrawer, useDrawerDataChanged } from '@/lib/drawer-store';
import { selectAll } from '@/lib/select-all';
import { PhoneLink } from '@/components/shared/PhoneLink';
import { cn } from '@/lib/utils';

interface Recipient {
  id: string;
  category: FestivalCategory;
  name: string;
  phone: string | null;
  /** WhatsApp digits; '' when the number is missing or not valid. */
  wa: string;
  familyNames: string;
}

/** A send log row (only the columns the screen needs). */
interface FestivalLog {
  id: string;
  sponsor_id: string | null;
  monthly_sponsor_id: string | null;
  sponsor_category: FestivalCategory | null;
  festival_key: string | null;
  festival_year: number | null;
  status: string;
  sent_at: string;
  recipient_phone: string | null;
}

interface OptOut { id: string; festival_id: string; sponsor_id: string | null; monthly_sponsor_id: string | null }

interface Skipped extends Recipient { reason: string }

const CATEGORY_LABELS: Record<FestivalCategory, string> = { general: 'Sponsors · நன்கொடையாளர்கள்', monthly: 'Monthly Sponsors · மாதாந்திர நன்கொடையாளர்கள்' };
const isSent = (l?: FestivalLog) => l?.status === 'sent' || l?.status === 'delivered';
const personKey = (category: FestivalCategory, id: string) => `${category}:${id}`;
const logPerson = (l: FestivalLog) => {
  const id = l.sponsor_category === 'monthly' ? l.monthly_sponsor_id : l.sponsor_id;
  return id ? personKey(l.sponsor_category === 'monthly' ? 'monthly' : 'general', id) : null;
};
const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const daysLabel = (n: number) => (n === 0 ? 'Today · இன்று' : n === 1 ? 'Tomorrow · நாளை' : `In ${n} days · ${n} நாட்களில்`);

export default function FestivalWishesPage() {
  const { appUser } = useAuth();
  const canEdit = appUser?.role === 'admin' || appUser?.role === 'collector';
  const [data, setData] = useState<FestivalData | null>(null);
  const [templates, setTemplates] = useState<FestivalTemplate[]>([]);
  const [general, setGeneral] = useState<Recipient[]>([]);
  const [monthly, setMonthly] = useState<Recipient[]>([]);
  const [logs, setLogs] = useState<FestivalLog[]>([]);
  const [optOuts, setOptOuts] = useState<OptOut[]>([]);
  const [ctx, setCtx] = useState<WishContext | null>(null);
  const [notReady, setNotReady] = useState(false);
  const [festivalKey, setFestivalKey] = useState<string | null>(null);
  const [cardQuery, setCardQuery] = useState('');
  const [cardFilter, setCardFilter] = useState<'upcoming' | 'all'>('upcoming');
  const [category, setCategory] = useState<FestivalCategory>('general');
  const [language, setLanguage] = useState<FestivalLanguage>('both');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Record<FestivalCategory, Set<string>>>({ general: new Set(), monthly: new Set() });
  const [drafts, setDrafts] = useState<{ en: string; ta: string }>({ en: '', ta: '' });
  const [check, setCheck] = useState<{ already: Recipient[]; otherList: Recipient[]; all: Recipient[] } | null>(null);
  const [queue, setQueue] = useState<Recipient[]>([]);
  const [position, setPosition] = useState(0);
  const [openedCurrent, setOpenedCurrent] = useState(false);
  const [autoBusy, setAutoBusy] = useState(false);
  const [skipped, setSkipped] = useState<Skipped[]>([]);
  const [batchSent, setBatchSent] = useState(0);
  const [batchDone, setBatchDone] = useState(false);

  const loadLogs = useCallback(async () => {
    const ty = Number(getTodayIST().slice(0, 4));
    const { data: rows } = await selectAll<FestivalLog>((from, to) => supabase.from('message_logs')
      .select('id, sponsor_id, monthly_sponsor_id, sponsor_category, festival_key, festival_year, status, sent_at, recipient_phone')
      .eq('message_type', 'festival_wish').gte('festival_year', ty - 1).lte('festival_year', ty + 1).order('id').range(from, to));
    setLogs(rows);
  }, []);
  const loadOptOuts = useCallback(async () => {
    const { data: rows, error } = await supabase.from('festival_opt_outs').select('id, festival_id, sponsor_id, monthly_sponsor_id');
    setOptOuts(error ? [] : (rows || []) as OptOut[]);
  }, []);

  useEffect(() => {
    (async () => {
      const [fd, t, s, m, fam] = await Promise.all([
        loadFestivalData({ activeOnly: true }).catch(() => null),
        supabase.from('festival_templates').select('*'),
        supabase.from('sponsors').select('id, full_name, preferred_name, phone, whatsapp').eq('status', 'active').is('deleted_at', null).order('full_name'),
        // Deleted / moved monthly sponsors are skipped (migration 00040 also marks them Stopped).
        supabase.from('monthly_sponsors').select('id, name, phone').eq('status', 'active').is('deleted_at', null).order('name'),
        supabase.from('monthly_family_members').select('monthly_sponsor_id, name, active, deleted_at').order('created_at'),
      ]);
      if (!fd || t.error) { setNotReady(true); return; }
      setData(fd);
      setTemplates((t.data || []) as FestivalTemplate[]);
      setGeneral((s.data || []).map((x) => ({ id: x.id, category: 'general', name: x.preferred_name || x.full_name, phone: x.whatsapp || x.phone, wa: whatsappNumber(x.whatsapp || x.phone), familyNames: '' })));
      const families = new Map<string, string[]>();
      for (const x of (fam.data || []) as { monthly_sponsor_id: string; name: string; active?: boolean; deleted_at?: string | null }[]) {
        if (x.active === false || x.deleted_at) continue;
        families.set(x.monthly_sponsor_id, [...(families.get(x.monthly_sponsor_id) || []), x.name]);
      }
      setMonthly((m.error ? [] : m.data || []).map((x) => ({ id: x.id, category: 'monthly', name: x.name, phone: x.phone, wa: whatsappNumber(x.phone), familyNames: joinNames(families.get(x.id) || []) })));
      setCtx(await loadWishContext());
      // ?festival=<key> (from the dashboard) opens that festival's send screen.
      const key = new URLSearchParams(window.location.search).get('festival');
      if (key) setFestivalKey(key);
    })();
    loadLogs();
    loadOptOuts();
  }, [loadLogs, loadOptOuts]);

  // Refresh "Sent ✓" after a "Did you send?" answer.
  useEffect(() => subscribePending(() => loadLogs()), [loadLogs]);
  useDrawerDataChanged(loadLogs);

  const occ = data?.occurrences.find((o) => o.festival.key === festivalKey) || null;
  const festival = occ?.festival;
  const year = occ?.year ?? Number(getTodayIST().slice(0, 4));

  function openFestival(key: string | null) {
    setFestivalKey(key);
    setQuery('');
    setSelected({ general: new Set(), monthly: new Set() });
    const url = new URL(window.location.href);
    if (key) url.searchParams.set('festival', key); else url.searchParams.delete('festival');
    window.history.replaceState(window.history.state, '', url);
  }

  // ---- Sent status and "Do not send" ---------------------------------------------------------
  const lastLogFor = useCallback((key: string, y: number) => {
    const map = new Map<string, FestivalLog>();
    for (const l of [...logs].filter((x) => x.festival_key === key && x.festival_year === y).sort((a, b) => a.sent_at.localeCompare(b.sent_at))) {
      if (l.status === 'failed') continue;
      const k = logPerson(l);
      if (k) map.set(k, l);
    }
    return map;
  }, [logs]);
  const lastLog = useMemo(() => (festival ? lastLogFor(festival.key, year) : new Map<string, FestivalLog>()), [festival, year, lastLogFor]);
  const statusOf = (p: Recipient) => lastLog.get(personKey(p.category, p.id));

  const optOutSet = useMemo(() => new Set(optOuts.map((o) => `${o.festival_id}:${o.sponsor_id ? personKey('general', o.sponsor_id) : personKey('monthly', o.monthly_sponsor_id!)}`)), [optOuts]);
  const isOptedOut = (festivalId: string, p: Recipient) => optOutSet.has(`${festivalId}:${personKey(p.category, p.id)}`);

  async function toggleOptOut(p: Recipient) {
    if (!festival) return;
    if (!canEdit) { toast.error('Only Admin or Staff can change this.'); return; }
    const existing = optOuts.find((o) => o.festival_id === festival.id && (p.category === 'general' ? o.sponsor_id === p.id : o.monthly_sponsor_id === p.id));
    const { error } = existing
      ? await supabase.from('festival_opt_outs').delete().eq('id', existing.id)
      : await supabase.from('festival_opt_outs').insert({ festival_id: festival.id, sponsor_id: p.category === 'general' ? p.id : null, monthly_sponsor_id: p.category === 'monthly' ? p.id : null });
    if (error) { toast.error(/festival_opt_outs/.test(error.message) ? 'This needs database migration 00042.' : 'Unable to save. Please try again.'); return; }
    if (!existing) setSelected((s) => { const next = new Set(s[p.category]); next.delete(p.id); return { ...s, [p.category]: next }; });
    toast.success(existing ? `${p.name} will get ${festival.name_en} wishes again` : `${p.name} will not get ${festival.name_en} wishes`);
    loadOptOuts();
  }

  /** Sent / pending for a festival's card: everyone in both lists, less "Do not send". */
  const cardCounts = useCallback((o: FestivalOccurrence) => {
    const sent = lastLogFor(o.festival.key, o.year);
    const everyone = [...general, ...monthly].filter((p) => !isOptedOut(o.festival.id, p));
    const done = everyone.filter((p) => isSent(sent.get(personKey(p.category, p.id)))).length;
    return { sent: done, pending: everyone.length - done };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [general, monthly, lastLogFor, optOutSet]);

  // ---- Templates and messages ------------------------------------------------------------
  const templateFor = useCallback((lang: 'en' | 'ta') => templates.find((t) => t.festival_id === festival?.id && t.category === category && t.language === lang), [templates, festival?.id, category]);
  useEffect(() => {
    setDrafts({ en: templateFor('en')?.body || '', ta: templateFor('ta')?.body || '' });
  }, [templateFor]);

  const messageFor = (p: Recipient) => (ctx && festival ? buildFestivalMessage(language, drafts, {
    sponsor_name: p.name, family_member_names: p.familyNames, wishes: { en: festival.wish_en, ta: festival.wish_ta }, year,
  }, ctx.organizationNames) : '');

  async function saveTemplate(lang: 'en' | 'ta', reset = false) {
    const t = templateFor(lang);
    if (!t) { toast.error('This festival has no template for this list yet. Add it in Settings → Festivals.'); return; }
    const body = reset ? t.default_body : drafts[lang];
    const { error } = await supabase.from('festival_templates').update({ body, updated_at: new Date().toISOString() }).eq('id', t.id);
    if (error) { toast.error('Unable to save the template.'); return; }
    setTemplates((all) => all.map((x) => (x.id === t.id ? { ...x, body } : x)));
    if (reset) setDrafts((d) => ({ ...d, [lang]: body }));
    toast.success(reset ? 'Template reset to default' : 'Template saved');
  }

  // ---- People ----------------------------------------------------------------------------
  const people = category === 'general' ? general : monthly;
  const visible = people.filter((p) => !query || p.name.toLowerCase().includes(query.toLowerCase()) || (p.phone || '').includes(query));
  const chosen = selected[category];
  const chosenPeople = people.filter((p) => chosen.has(p.id) && !(festival && isOptedOut(festival.id, p)));
  const previewPerson = chosenPeople[0] || visible[0];

  function toggle(id: string) {
    setSelected((s) => {
      const next = new Set(s[category]);
      if (next.has(id)) next.delete(id); else next.add(id);
      return { ...s, [category]: next };
    });
  }
  function toggleAll(on: boolean) {
    const pickable = visible.filter((p) => !(festival && isOptedOut(festival.id, p)));
    setSelected((s) => ({ ...s, [category]: on ? new Set([...Array.from(s[category]), ...pickable.map((p) => p.id)]) : new Set() }));
  }

  // ---- Sending ---------------------------------------------------------------------------
  /** Numbers that already got this festival's wish this year from the other list (or another person). */
  const sentNumbers = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of lastLog.values()) if (l.recipient_phone) map.set(l.recipient_phone, logPerson(l) || '');
    return map;
  }, [lastLog]);

  function startSend() {
    if (chosenPeople.length === 0 || !festival) return;
    const already = chosenPeople.filter((p) => statusOf(p));
    const otherList = chosenPeople.filter((p) => !statusOf(p) && p.wa && sentNumbers.has(p.wa) && sentNumbers.get(p.wa) !== personKey(p.category, p.id));
    if (already.length || otherList.length) { setCheck({ already, otherList, all: chosenPeople }); return; }
    begin(chosenPeople);
  }

  function begin(list: Recipient[]) {
    const q: Recipient[] = [];
    const skip: Skipped[] = [];
    const seen = new Map<string, string>();
    for (const p of list) {
      const text = messageFor(p);
      const missing = unfilledPlaceholders(text);
      if (!p.wa) skip.push({ ...p, reason: p.phone ? 'Invalid number' : 'No phone number' });
      else if (!text.trim()) skip.push({ ...p, reason: 'No template for this list' });
      else if (missing.length) skip.push({ ...p, reason: `Message has unfilled ${missing.map((m) => `{{${m}}}`).join(', ')}` });
      else if (seen.has(p.wa)) skip.push({ ...p, reason: `Same number as ${seen.get(p.wa)} — sent once` });
      else { seen.set(p.wa, p.name); q.push(p); }
    }
    setQueue(q);
    setSkipped(skip);
    setBatchSent(0);
    setPosition(0);
    setOpenedCurrent(false);
    setBatchDone(q.length === 0);
  }

  const logBase = (p: Recipient, text: string) => ({
    sponsorId: p.category === 'general' ? p.id : null,
    monthlySponsorId: p.category === 'monthly' ? p.id : null,
    sponsorName: p.name, sponsorPhone: p.phone,
    messageType: 'festival_wish' as const, typeLabel: `${festival?.name_en} Wish`,
    festivalKey: festival?.key, festivalYear: year, sponsorCategory: p.category, language,
    occurrenceDate: getTodayIST(), messageText: text, recipient: 'sponsor' as const, recipientPhone: p.wa,
    alert: { kind: 'festival' as const, event: festival?.name_en },
    by: { id: appUser?.id, name: appUser?.full_name || appUser?.email },
  });

  async function sendAllAutomatic() {
    setAutoBusy(true);
    let failed = 0;
    for (let i = 0; i < queue.length; i += 1) {
      setPosition(i);
      const p = queue[i];
      const text = messageFor(p);
      const result = await sendViaApi(p.wa, text);
      if (!result.success) failed += 1; else setBatchSent((n) => n + 1);
      await logMessage({ ...logBase(p, text), channel: 'whatsapp_api', status: result.success ? 'sent' : 'failed', errorMessage: result.error, providerMessageId: result.messageId });
    }
    setAutoBusy(false);
    setPosition(queue.length);
    setBatchDone(true);
    loadLogs();
    if (failed) toast.error(`${failed} could not be sent automatically. Switch to Manual mode in Settings to use WhatsApp links.`);
    else toast.success('All wishes sent');
  }

  function next() {
    setOpenedCurrent(false);
    setPosition((i) => {
      if (i + 1 >= queue.length) setBatchDone(true);
      return i + 1;
    });
  }
  function closeBatch() { setQueue([]); setSkipped([]); setBatchDone(false); }

  const current = queue[position];
  const automatic = ctx?.messaging.sendMode === 'automatic';
  const sentCount = people.filter((p) => isSent(statusOf(p))).length;

  // ---- Festival cards ----------------------------------------------------------------------
  const cards = (data?.occurrences || [])
    .filter((o) => cardFilter === 'all' || o.date)
    .filter((o) => !cardQuery || `${o.festival.name_en} ${o.festival.name_ta}`.toLowerCase().includes(cardQuery.toLowerCase()));

  return (
    <AppLayout>
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">பண்டிகை வாழ்த்துகள்</p>
            <h1 className="text-2xl font-semibold mt-1">Festival Wishes</h1>
            <p className="text-sm text-muted-foreground mt-1">Send festival greetings to sponsors and monthly sponsors in Tamil, English or both.</p>
          </div>
          <Link href="/settings/festivals"><Button variant="outline" className="h-11"><Settings2 className="h-4 w-4 mr-2" />Festivals & dates</Button></Link>
        </div>

        {notReady ? (
          <Card className="p-6 text-sm text-muted-foreground">Festival Wishes needs database migration 00019.</Card>
        ) : !data ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : !festival ? (
          <>
            {!data.datesReady && <Card className="p-4 text-sm text-warning border-warning/40">Festival dates need database migration 00042. Run it in the Supabase SQL Editor.</Card>}
            <Card className="p-3 flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input value={cardQuery} onChange={(e) => setCardQuery(e.target.value)} placeholder="Search festivals · பண்டிகை தேடல்" className="pl-9 h-10" />
              </div>
              <div className="flex gap-1">
                <Button variant={cardFilter === 'upcoming' ? 'secondary' : 'ghost'} className="h-10" onClick={() => setCardFilter('upcoming')}>Upcoming · வரவிருக்கும்</Button>
                <Button variant={cardFilter === 'all' ? 'secondary' : 'ghost'} className="h-10" onClick={() => setCardFilter('all')}>All · அனைத்தும்</Button>
              </div>
            </Card>
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {cards.map((o) => {
                const c = cardCounts(o);
                return (
                  <button key={o.festival.id} type="button" onClick={() => openFestival(o.festival.key)} className="text-left">
                    <Card className={cn('p-4 h-full hover:shadow-md hover:border-primary/40 transition', o.daysLeft != null && o.daysLeft <= 3 && 'border-primary/50 bg-primary/5')}>
                      <div className="flex items-start gap-3">
                        <span className="text-3xl leading-none" aria-hidden>{o.festival.emoji || '🎊'}</span>
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold break-words">{o.festival.name_en}</div>
                          <div className="text-sm text-muted-foreground break-words">{o.festival.name_ta}</div>
                        </div>
                      </div>
                      <div className="mt-3 text-sm flex flex-wrap items-center gap-2">
                        {o.date ? (
                          <>
                            <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />{longDate(o.date)}</span>
                            <Badge variant={o.daysLeft! <= 3 ? 'default' : 'secondary'} className="font-normal">{daysLabel(o.daysLeft!)}</Badge>
                            {o.status === 'confirm_date' && <Badge variant="outline" className="text-warning border-warning/40 font-normal">{DATE_STATUS_LABELS.confirm_date}</Badge>}
                          </>
                        ) : (
                          <Badge variant="outline" className="text-warning border-warning/40 font-normal">{DATE_STATUS_LABELS[o.status === 'dated' ? 'set_date' : o.status]} ({o.year})</Badge>
                        )}
                      </div>
                      <div className="mt-2 text-xs text-muted-foreground">{o.year}: {c.sent} sent ✓ · {c.pending} pending</div>
                    </Card>
                  </button>
                );
              })}
              {cards.length === 0 && <Card className="p-8 text-center text-sm text-muted-foreground sm:col-span-2 xl:col-span-3">No festivals found. Try All, or add one in Settings → Festivals.</Card>}
            </div>
          </>
        ) : (
          <>
            <Card className="p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="ghost" className="h-11 -ml-2" onClick={() => openFestival(null)}><ArrowLeft className="h-4 w-4 mr-1.5" />All festivals</Button>
                <span className="text-3xl leading-none" aria-hidden>{festival.emoji || '🎊'}</span>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold break-words">{festival.name_en} · {festival.name_ta}</div>
                  <div className="text-sm text-muted-foreground">
                    {occ?.date ? `${longDate(occ.date)} · ${daysLabel(occ.daysLeft!)}` : `${DATE_STATUS_LABELS[occ?.status === 'confirm_date' ? 'confirm_date' : 'set_date']} — wishes are for ${year}`}
                  </div>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <Label className="shrink-0">Language · மொழி</Label>
                <div className="flex gap-1">
                  {(['ta', 'en', 'both'] as const).map((l) => (
                    <Button key={l} variant={language === l ? 'secondary' : 'ghost'} className="h-10" onClick={() => setLanguage(l)}>{LANGUAGE_LABELS[l]}</Button>
                  ))}
                </div>
              </div>
              {(festival.wish_en || festival.wish_ta) && (
                <p className="text-xs text-muted-foreground break-words">
                  Wish line ({'{{festival_wish}}'}): {festival.wish_ta} / {festival.wish_en} · <Link href="/settings/festivals" className="text-primary hover:underline">Edit in Settings → Festivals</Link>
                </p>
              )}
            </Card>

            <Tabs value={category} onValueChange={(v) => { setCategory(v as FestivalCategory); setQuery(''); }}>
              <TabsList className="h-auto flex-wrap">
                <TabsTrigger value="general" className="min-h-10">{CATEGORY_LABELS.general}</TabsTrigger>
                <TabsTrigger value="monthly" className="min-h-10">{CATEGORY_LABELS.monthly}</TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="grid lg:grid-cols-[1fr_1.1fr] gap-5">
              <Card className="p-4 space-y-3 min-w-0">
                <div className="relative">
                  <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                  <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name or phone" className="pl-9" />
                </div>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <label className="flex items-center gap-2 cursor-pointer min-h-10">
                    <Checkbox className="h-5 w-5" checked={visible.length > 0 && visible.filter((p) => !isOptedOut(festival.id, p)).every((p) => chosen.has(p.id))} onCheckedChange={(v) => toggleAll(v === true)} />
                    Select all · அனைத்தும்
                  </label>
                  <span className="text-muted-foreground text-right">{chosenPeople.length} selected · {sentCount} of {people.length} sent</span>
                </div>
                <div className="divide-y divide-border max-h-[28rem] overflow-y-auto scrollbar-thin -mx-1">
                  {visible.map((p) => {
                    const log = statusOf(p);
                    const out = isOptedOut(festival.id, p);
                    return (
                      <div key={p.id} className={cn('flex items-center gap-3 px-1 py-2', out && 'opacity-60')}>
                        <label className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer min-h-10">
                          <Checkbox className="h-5 w-5" checked={chosen.has(p.id) && !out} disabled={out} onCheckedChange={() => toggle(p.id)} />
                          <span className="flex-1 min-w-0">
                            <span className="block text-sm font-medium truncate">{p.name}</span>
                            <span className="block text-xs text-muted-foreground truncate">
                              {p.phone || 'No phone'}{p.phone && !p.wa ? ' (invalid)' : ''}{p.familyNames ? ` · Family: ${p.familyNames}` : ''}
                            </span>
                          </span>
                        </label>
                        {out && <Badge variant="outline" className="font-normal shrink-0">Not sending</Badge>}
                        {log && (
                          <Badge variant="outline" className={cn('shrink-0', log.status === 'opened' ? 'text-warning border-warning/40' : 'text-success border-success/30 bg-success/10')} title={formatSentAt(log.sent_at)}>
                            {log.status === 'opened' ? 'Opened' : 'Sent ✓'}
                          </Badge>
                        )}
                        {canEdit && (
                          <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0" title={out ? 'Send this festival again' : `Do not send ${festival.name_en} wishes to ${p.name}`}
                            aria-label={out ? `Send ${festival.name_en} wishes to ${p.name} again` : `Do not send ${festival.name_en} wishes to ${p.name}`} onClick={() => toggleOptOut(p)}>
                            {out ? <Undo2 className="h-4 w-4" /> : <Ban className="h-4 w-4 text-muted-foreground" />}
                          </Button>
                        )}
                      </div>
                    );
                  })}
                  {visible.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No one found.</p>}
                </div>
                <Button className="w-full h-11" disabled={chosenPeople.length === 0 || !ctx} onClick={startSend}>
                  <MessageCircle className="h-4 w-4 mr-2" />Send to {chosenPeople.length} selected
                </Button>
              </Card>

              <div className="space-y-5 min-w-0">
                <Card className="p-4 space-y-3">
                  <h3 className="font-semibold text-sm">Template · {festival.name_en} · {category === 'general' ? 'Sponsors' : 'Monthly Sponsors'}</h3>
                  {!templateFor('en') && !templateFor('ta') && <p className="text-sm text-warning">No template for this list yet.</p>}
                  {(language === 'both' ? (['ta', 'en'] as const) : [language]).map((lang) => (
                    <div key={lang} className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <Label>{lang === 'ta' ? 'Tamil' : 'English'}</Label>
                        {canEdit && (
                          <div className="flex gap-1">
                            <Button size="sm" variant="ghost" className="h-9 text-xs" onClick={() => saveTemplate(lang, true)}><RotateCcw className="h-3 w-3 mr-1" />Reset to default</Button>
                            <Button size="sm" variant="outline" className="h-9 text-xs" onClick={() => saveTemplate(lang)}><Save className="h-3 w-3 mr-1" />Save</Button>
                          </div>
                        )}
                      </div>
                      <Textarea lang={lang} value={drafts[lang]} onChange={(e) => setDrafts((d) => ({ ...d, [lang]: e.target.value }))} rows={9} className="text-sm" readOnly={!canEdit} />
                    </div>
                  ))}
                  <p className="text-xs text-muted-foreground">
                    Placeholders: {'{{sponsor_name}}'}, {'{{festival_wish}}'} (this festival&apos;s wish), {'{{year}}'} ({year}), {'{{organization_name}}'} (VP TRUST in English, the Tamil name in Tamil){category === 'monthly' ? <>, {'{{family_member_names}}'} — its line is left out when there are no family members</> : null}. A message with an unfilled placeholder is never sent.
                  </p>
                </Card>

                <Card className="p-4 space-y-2">
                  <h3 className="font-semibold text-sm">Preview{previewPerson ? ` — ${previewPerson.name}` : ''}</h3>
                  {previewPerson ? (
                    <>
                      <p className="text-sm whitespace-pre-line break-words rounded-md bg-muted p-3">{messageFor(previewPerson)}</p>
                      {unfilledPlaceholders(messageFor(previewPerson)).length > 0 && (
                        <p className="text-xs text-destructive">Not filled: {unfilledPlaceholders(messageFor(previewPerson)).map((m) => `{{${m}}}`).join(', ')} — this message will not be sent.</p>
                      )}
                    </>
                  ) : <p className="text-sm text-muted-foreground">Nobody to preview yet.</p>}
                </Card>
              </div>
            </div>
          </>
        )}
      </div>

      {(queue.length > 0 || batchDone) && (
        <div className="fixed inset-x-0 bottom-16 lg:bottom-0 z-40 p-4 flex justify-center pointer-events-none">
          <Card className="w-full max-w-lg p-4 shadow-xl pointer-events-auto space-y-3 max-h-[70vh] overflow-y-auto">
            {!batchDone && current ? (
              <>
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium">Sending {position + 1} of {queue.length}</span>
                  <Button size="sm" variant="ghost" onClick={closeBatch} disabled={autoBusy}>Stop</Button>
                </div>
                <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                  <div className="h-full bg-primary transition-all" style={{ width: `${(position / queue.length) * 100}%` }} />
                </div>
                <div className="text-sm"><span className="font-medium">{current.name}</span> · {displayPhone(current.phone)}</div>
                {automatic ? (
                  <Button className="w-full h-11" disabled={autoBusy} onClick={sendAllAutomatic}>{autoBusy ? 'Sending…' : `Send all ${queue.length} automatically`}</Button>
                ) : (
                  <>
                    <div className="flex gap-2">
                      <PhoneLink
                        className="flex-1"
                        href={buildWhatsAppUrl(current.phone, messageFor(current))}
                        newTab
                        onClick={() => {
                          const p = current;
                          // Logged as Opened; it becomes Sent ✓ only when staff answer "Did you send?".
                          logMessage({ ...logBase(p, messageFor(p)), channel: 'whatsapp_link', status: 'opened' }).then(() => loadLogs());
                          setBatchSent((n) => n + 1);
                          setOpenedCurrent(true);
                        }}
                      >
                        <Button className="w-full h-11 bg-green-600 hover:bg-green-700 text-white"><MessageCircle className="h-4 w-4 mr-2" />Open WhatsApp</Button>
                      </PhoneLink>
                      <Button variant={openedCurrent ? 'default' : 'outline'} className="h-11" onClick={next}>{openedCurrent ? 'Next →' : 'Skip'}</Button>
                    </div>
                    <p className="text-xs text-muted-foreground">Send it in WhatsApp, come back, then press Next. It is marked Sent ✓ only after you confirm.</p>
                  </>
                )}
              </>
            ) : (
              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span>{automatic ? 'Sent' : 'Opened'}: {batchSent} · Skipped: {skipped.length}{automatic ? '' : '. Confirm each send when asked.'}</span>
                  <Button size="sm" variant="outline" onClick={closeBatch}>Close</Button>
                </div>
                <SkippedList people={skipped} />
              </div>
            )}
          </Card>
        </div>
      )}

      <Dialog open={!!check} onOpenChange={(o) => { if (!o) setCheck(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Send again? · மீண்டும் அனுப்பவா?</DialogTitle>
            <DialogDescription>Some of the {check?.all.length} selected already have this {festival?.name_en} {year} wish.</DialogDescription>
          </DialogHeader>
          {check && (
            <div className="space-y-3 text-sm min-w-0">
              {check.already.length > 0 && (
                <div><span className="font-medium">Already sent ({check.already.length}):</span> <span className="text-muted-foreground break-words">{check.already.map((p) => p.name).join(', ')}</span></div>
              )}
              {check.otherList.length > 0 && (
                <div><span className="font-medium">Same number already sent from the other list ({check.otherList.length}):</span> <span className="text-muted-foreground break-words">{check.otherList.map((p) => p.name).join(', ')}</span></div>
              )}
              <div className="flex flex-col sm:flex-row-reverse gap-2 pt-1">
                <Button className="h-11" onClick={() => { const all = check.all; setCheck(null); begin(all); }}>Send to all {check.all.length}</Button>
                <Button variant="outline" className="h-11" onClick={() => {
                  const skip = new Set([...check.already, ...check.otherList].map((p) => p.id));
                  const rest = check.all.filter((p) => !skip.has(p.id));
                  setCheck(null);
                  if (rest.length) begin(rest); else toast.message('Nobody left to send to.');
                }}>Skip them ({check.all.length - new Set([...check.already, ...check.otherList].map((p) => p.id)).size} left)</Button>
                <Button variant="ghost" className="h-11" onClick={() => setCheck(null)}>Cancel</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}

/** Recipients not sent to, with the reason and an Edit link. */
function SkippedList({ people }: { people: Skipped[] }) {
  if (!people.length) return null;
  return (
    <ul className="space-y-1">
      {people.map((p) => (
        <li key={`${p.category}-${p.id}`} className="flex items-center justify-between gap-2 rounded border border-border px-2 py-1">
          <span className="min-w-0 break-words">{p.name} <span className="text-muted-foreground">· {p.reason}</span></span>
          {p.category === 'monthly'
            ? <Button size="sm" variant="ghost" onClick={() => openMonthlySponsorDrawer(p.id)}>Edit</Button>
            : <Link href={`/sponsors/${p.id}`}><Button size="sm" variant="ghost">Edit</Button></Link>}
        </li>
      ))}
    </ul>
  );
}

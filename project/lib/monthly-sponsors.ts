import type { MonthlyFamilyMember, MonthlyPayment, MonthlySponsor } from '@/lib/types';
import { RAASIS, STARS, raasisOfStar } from '@/lib/natchathiram';
import { addDays, starDaysFor, type StarCalendarDay, type StarDayOccurrence } from '@/lib/star-days';
import { formatCurrency } from '@/lib/constants';

// Pure helpers (no Supabase) shared by pages, the reminder engine and the cron job.

export const DEFAULT_STAR_REMINDER_DAYS = 2;

export const MONTHLY_STATUS_LABELS: Record<MonthlySponsor['status'], string> = {
  active: 'Active',
  paused: 'Paused',
  stopped: 'Stopped',
};

/** Today's date in IST as YYYY-MM-DD. */
export function todayIst(): string {
  return new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

export function monthKey(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 10);
}

/** Payment due date in a month, moving day 29–31 to the month's last day when needed. */
export function paymentDueDate(paymentDay: number, month: string): string {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month.slice(0, 8)}${String(Math.min(paymentDay, last)).padStart(2, '0')}`;
}

/** e.g. "Sat, 31 Oct 2026". */
export function formatStarDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** e.g. "7:12 am, 31 Oct" in IST. */
export function formatIstTime(iso: string, withDate = true): string {
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true,
    ...(withDate ? { day: 'numeric', month: 'short' } : {}),
  });
}

/** Raasi to show for a sponsor: the stored one, else the star's Raasi when it has only one. */
export function effectiveRaasi(sponsor: Pick<MonthlySponsor, 'raasi' | 'star'>): number | null {
  if (sponsor.raasi != null) return sponsor.raasi;
  if (sponsor.star == null) return null;
  const r = raasisOfStar(sponsor.star);
  return r.length === 1 ? r[0] : null;
}

export interface UpcomingStarDay {
  sponsor: MonthlySponsor;
  occurrence: StarDayOccurrence;
  daysUntil: number;
}

/**
 * Star days of active sponsors from `from` for `days` days. `rows` should
 * start a day before `from` so a star that also covered the previous sunrise
 * isn't counted twice.
 */
export function upcomingStarDays(sponsors: MonthlySponsor[], rows: StarCalendarDay[], from: string, days: number): UpcomingStarDay[] {
  const to = addDays(from, days - 1);
  const out: UpcomingStarDay[] = [];
  for (const sponsor of sponsors) {
    if (sponsor.status !== 'active' || sponsor.star == null) continue;
    for (const occurrence of starDaysFor(sponsor.star, rows)) {
      if (occurrence.date >= from && occurrence.date <= to) {
        out.push({ sponsor, occurrence, daysUntil: daysBetween(from, occurrence.date) });
      }
    }
  }
  return out.sort((a, b) => a.occurrence.date.localeCompare(b.occurrence.date) || a.sponsor.name.localeCompare(b.sponsor.name));
}

export interface PaymentDue {
  sponsor: MonthlySponsor;
  month: string;
  dueDate: string;
  /** Negative when overdue. */
  daysUntil: number;
}

/**
 * Unpaid contributions that are due within `leadDays` days or already overdue
 * this month, for active sponsors with a payment day.
 */
export function paymentsDue(sponsors: MonthlySponsor[], payments: MonthlyPayment[], today: string, leadDays: number): PaymentDue[] {
  const paid = new Set(payments.filter((p) => p.status === 'paid').map((p) => `${p.monthly_sponsor_id}|${p.month}`));
  const out: PaymentDue[] = [];
  for (const sponsor of sponsors) {
    if (sponsor.status !== 'active' || !sponsor.payment_day) continue;
    for (const month of [monthKey(today), shiftMonth(monthKey(today), 1)]) {
      const dueDate = paymentDueDate(sponsor.payment_day, month);
      const daysUntil = daysBetween(today, dueDate);
      const relevant = month === monthKey(today) ? daysUntil <= leadDays : daysUntil <= leadDays && daysUntil >= 0;
      if (relevant && !paid.has(`${sponsor.id}|${month}`)) out.push({ sponsor, month, dueDate, daysUntil });
    }
  }
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

/** Variables for the Star Day Wish template. */
export function starWishVariables(sponsor: MonthlySponsor, starDate: string): Record<string, string> {
  const raasi = effectiveRaasi(sponsor);
  return {
    sponsor_name: sponsor.name,
    star_name: sponsor.star != null ? STARS[sponsor.star].ta : '',
    raasi_name: raasi != null ? RAASIS[raasi].ta : '',
    star_date: formatStarDate(starDate),
    monthly_amount: sponsor.monthly_amount != null ? formatCurrency(Number(sponsor.monthly_amount)) : '',
  };
}

export function whenLabel(daysUntil: number): string {
  if (daysUntil === 0) return 'Today';
  if (daysUntil === 1) return 'Tomorrow';
  if (daysUntil < 0) return `${-daysUntil} day${daysUntil === -1 ? '' : 's'} overdue`;
  return `In ${daysUntil} days`;
}

/** The monthly sponsor record behind an entry (itself, or a family member's sponsor). */
export function parentIdOf(sponsor: MonthlySponsor): string {
  return sponsor.family_of?.parentId || sponsor.id;
}

/** "Priya (Daughter of Ravi)" for a family member, else the sponsor's name. */
export function subjectLabel(sponsor: MonthlySponsor): string {
  return sponsor.family_of ? `${sponsor.name} (${sponsor.family_of.relationship} of ${sponsor.family_of.parentName})` : sponsor.name;
}

/**
 * Family members with a star, as entries alongside their monthly sponsor so
 * star days, reminders and wishes include them. They use their own phone,
 * else the sponsor's, and follow the sponsor's status.
 */
export function familyStarSubjects(sponsors: MonthlySponsor[], members: MonthlyFamilyMember[]): MonthlySponsor[] {
  const byId = new Map(sponsors.map((s) => [s.id, s]));
  const out: MonthlySponsor[] = [];
  for (const m of members) {
    const parent = byId.get(m.monthly_sponsor_id);
    if (!parent || m.star == null) continue;
    const relationship = m.relationship === 'Other' ? m.relationship_other?.trim() || 'Family member' : m.relationship;
    out.push({
      ...parent,
      id: `${parent.id}:${m.id}`,
      name: m.name,
      phone: m.phone || parent.phone,
      dob: m.dob,
      star: m.star,
      raasi: m.raasi,
      family_of: { parentId: parent.id, parentName: parent.name, relationship, memberId: m.id },
    });
  }
  return out;
}

// ---------------------------------------------------------------- list order
export type MonthlySortKey = 'registered' | 'name' | 'next_due';

/** When the sponsor was registered: created_at, else the start date (older rows). */
export function registeredOn(s: Pick<MonthlySponsor, 'created_at' | 'start_date'>): string {
  return (s.created_at || (s.start_date ? `${s.start_date}T00:00:00Z` : '') || '');
}

/** "12 Mar 2025" in IST, or '' when unknown. */
export function registeredLabel(s: Pick<MonthlySponsor, 'created_at' | 'start_date'>): string {
  const iso = registeredOn(s);
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

type DueSponsor = Pick<MonthlySponsor, 'payment_day' | 'start_date' | 'reminder_recurrence'> & { sponsor_events?: unknown };
type DueEvent = { on: string; event_key: string; is_hidden?: boolean; label?: { paksha?: string | null } };

/**
 * The sponsor's next due date on or after `today`: the next payment day (for
 * day-of-month sponsors), the next Amavasai / Pournami (for those), and the
 * next day of any event in their Monthly Event list — whichever comes first.
 */
export function nextDueDate(s: DueSponsor, events: DueEvent[], today: string): string | null {
  const out: string[] = [];
  const rec = s.reminder_recurrence === 'amavasai' || s.reminder_recurrence === 'pournami' ? s.reminder_recurrence : 'monthly';
  if (rec === 'monthly') {
    const day = s.payment_day || (s.start_date ? Number(s.start_date.slice(8, 10)) : 0);
    if (day) {
      const [y, m] = today.split('-').map(Number);
      for (const [yy, mm] of [[y, m], [m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1]]) {
        const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
        const d = `${yy}-${String(mm).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
        if (d >= today) { out.push(d); break; }
      }
    }
  }
  const keys = new Set<string>(rec === 'monthly' ? [] : [rec]);
  for (const e of (Array.isArray(s.sponsor_events) ? s.sponsor_events : []) as { event_key?: string; paksha?: string }[]) {
    if (e?.event_key) keys.add(e.event_key);
  }
  const evs = (Array.isArray(s.sponsor_events) ? s.sponsor_events : []) as { event_key?: string; paksha?: string }[];
  const ev = events.find((e) => e.on >= today && !e.is_hidden && keys.has(e.event_key) && (!s.start_date || e.on >= s.start_date)
    && evs.every((x) => x.event_key !== e.event_key || !x.paksha || x.paksha === 'both' || !e.label?.paksha || x.paksha === e.label.paksha));
  if (ev) out.push(ev.on);
  return out.length ? out.sort()[0] : null;
}

/**
 * Monthly Sponsors list order: by registration date, oldest first (default),
 * by name A–Z, or by next due date (soonest first). Ties, and rows with no
 * date (which go last), fall back to name.
 */
export function sortMonthlySponsors<T extends Pick<MonthlySponsor, 'name' | 'created_at' | 'start_date'> & Partial<DueSponsor>>(
  rows: T[], key: MonthlySortKey = 'registered', ctx: { events?: DueEvent[]; today?: string } = {},
): T[] {
  const byName = (a: T, b: T) => (a.name || '').localeCompare(b.name || '', 'en', { sensitivity: 'base' });
  const value = (r: T) => key === 'next_due'
    ? nextDueDate({ payment_day: r.payment_day ?? null, start_date: r.start_date, reminder_recurrence: r.reminder_recurrence, sponsor_events: r.sponsor_events }, ctx.events || [], ctx.today || '') || ''
    : registeredOn(r);
  const cache = new Map(rows.map((r) => [r, value(r)]));
  return [...rows].sort((a, b) => {
    if (key === 'name') return byName(a, b);
    const ra = cache.get(a)!, rb = cache.get(b)!;
    if (ra && rb && ra !== rb) return ra < rb ? -1 : 1;
    if (!ra !== !rb) return ra ? -1 : 1;
    return byName(a, b);
  });
}

/** Search by name, star, or phone (any format: "98765 43210", "+91…", "971…"). */
export function matchesSponsorSearch(query: string, fields: (string | null | undefined)[], phones: (string | null | undefined)[]): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (fields.some((v) => v?.toLowerCase().includes(q))) return true;
  const digits = q.replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length < 3) return false;
  return phones.some((p) => (p || '').replace(/\D/g, '').includes(digits));
}

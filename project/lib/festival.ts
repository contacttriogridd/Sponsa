import type { OrganizationNames } from '@/lib/organization';

// Pure (no Supabase): Festival Wishes text and family-member helpers.

export type FestivalCategory = 'general' | 'monthly';
export type FestivalLanguage = 'en' | 'ta' | 'both';

export interface Festival {
  id: string;
  key: string;
  name_en: string;
  name_ta: string;
  is_active: boolean;
  sort_order: number;
  /** Migration 00042. */
  emoji?: string | null;
  /** The {{festival_wish}} line; may contain {{year}}. */
  wish_en?: string | null;
  wish_ta?: string | null;
  /** 'MM-DD' for festivals on the same day every year (New Year, Republic Day, Independence Day, Christmas). */
  fixed_date?: string | null;
}

/** One festival's date in one year (festival_dates, migration 00042). */
export interface FestivalDate {
  id?: string;
  festival_id: string;
  year: number;
  date: string;
  confirmed: boolean;
}

/** The data one message is filled with. */
export interface FestivalFill {
  sponsor_name: string;
  family_member_names?: string | null;
  /** The festival's wish line in each language. */
  wishes?: { en?: string | null; ta?: string | null };
  /** The festival's year, for {{year}}. */
  year?: number;
}

export interface FestivalTemplate {
  id: string;
  festival_id: string;
  category: FestivalCategory;
  language: 'en' | 'ta';
  body: string;
  default_body: string;
}

export const LANGUAGE_LABELS: Record<FestivalLanguage, string> = { ta: 'Tamil', en: 'English', both: 'Both' };

/**
 * Fills one language's template. {{organization_name}} is VP TRUST in English
 * and the Tamil name in Tamil. A line whose {{family_member_names}} is empty
 * is removed entirely, so no gap is left.
 */
export function fillFestivalTemplate(
  template: string,
  language: 'en' | 'ta',
  data: FestivalFill,
  org: OrganizationNames,
): string {
  const values: Record<string, string> = {
    sponsor_name: data.sponsor_name,
    family_member_names: data.family_member_names?.trim() || '',
    organization_name: language === 'ta' ? org.org_name_ta : org.org_name_en,
  };
  if (data.year != null) values.year = String(data.year);
  // The wish line may itself contain {{year}}; it is filled first, then everything else.
  const wish = data.wishes?.[language]?.trim();
  if (wish) values.festival_wish = wish.replace(/\{\{\s*year\s*\}\}/g, values.year ?? '{{year}}');
  // Unknown or empty placeholders are left in the text so the send screen can refuse the message.
  return template.replace(/\r\n?/g, '\n').split('\n')
    .filter((line) => !(/\{\{\s*family_member_names\s*\}\}/.test(line) && !values.family_member_names))
    .map((line) => line.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, key: string) => values[key] || m))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The message in the chosen language; Both is Tamil, then English. */
export function buildFestivalMessage(
  language: FestivalLanguage,
  templates: { en: string; ta: string },
  data: FestivalFill,
  org: OrganizationNames,
): string {
  if (language === 'both') {
    return `${fillFestivalTemplate(templates.ta, 'ta', data, org)}\n\n${fillFestivalTemplate(templates.en, 'en', data, org)}`;
  }
  return fillFestivalTemplate(templates[language], language, data, org);
}

/** "Priya, Arun and Meena" style list. */
export function joinNames(names: string[]): string {
  const clean = names.map((n) => n.trim()).filter(Boolean);
  if (clean.length <= 1) return clean[0] || '';
  return `${clean.slice(0, -1).join(', ')} and ${clean[clean.length - 1]}`;
}

export const FAMILY_RELATIONSHIPS = [
  { value: 'Spouse', label: 'Spouse / மனைவி/கணவர்' },
  { value: 'Son', label: 'Son / மகன்' },
  { value: 'Daughter', label: 'Daughter / மகள்' },
  { value: 'Father', label: 'Father / தந்தை' },
  { value: 'Mother', label: 'Mother / தாய்' },
  { value: 'Grandfather', label: 'Grandfather / தாத்தா' },
  { value: 'Grandmother', label: 'Grandmother / பாட்டி' },
  { value: 'Brother', label: 'Brother / சகோதரன்' },
  { value: 'Sister', label: 'Sister / சகோதரி' },
  { value: 'Other', label: 'Other / மற்றவை' },
] as const;

export type FamilyRelationship = (typeof FAMILY_RELATIONSHIPS)[number]['value'];

export function relationshipLabel(m: { relationship: string; relationship_other?: string | null }): string {
  return m.relationship === 'Other' ? m.relationship_other?.trim() || 'Family member' : m.relationship;
}

/** The IST year a festival send belongs to, so each year's festival is separate. */
export function festivalYear(now: Date = new Date()): number {
  return new Date(now.getTime() + 330 * 60 * 1000).getUTCFullYear();
}

// ---- 30 Dec 2026: every festival -------------------------------------------------------------

/** Placeholders still in a message (it must never be sent like that). */
export function unfilledPlaceholders(text: string): string[] {
  return Array.from(new Set(Array.from(text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)).map((m) => m[1])));
}

/** The standard layouts for a new festival's four templates (same text as migration 00042). */
export const DEFAULT_FESTIVAL_LAYOUTS: Record<FestivalCategory, { en: string; ta: string }> = {
  general: {
    en: 'Dear {{sponsor_name}},\n\n{{festival_wish}}\n\nYour kind support helps us serve food to those in hunger. Thank you.\n\nWith gratitude,\n{{organization_name}}',
    ta: 'அன்புள்ள {{sponsor_name}} அவர்களுக்கு,\n\n{{festival_wish}}\n\nபசித்தோருக்கு உணவளிக்கும் எங்கள் பணிக்கு நீங்கள் அளிக்கும் ஆதரவுக்கு மனமார்ந்த நன்றி.\n\nநன்றியுடன்,\n{{organization_name}}',
  },
  monthly: {
    en: 'Dear {{sponsor_name}} and family,\n\n{{festival_wish}}\n\nOur special wishes to {{family_member_names}}.\n\nYour monthly support keeps our annadhanam going. Thank you for your trust and generosity.\n\nWith gratitude,\n{{organization_name}}',
    ta: 'அன்புள்ள {{sponsor_name}} அவர்களுக்கும் குடும்பத்தினருக்கும்,\n\n{{festival_wish}}\n\n{{family_member_names}} உட்பட குடும்பத்தினர் அனைவருக்கும் எங்கள் சிறப்பு வாழ்த்துகள்.\n\nமாதந்தோறும் நீங்கள் அளிக்கும் ஆதரவால் எங்கள் அன்னதானப் பணி தொடர்கிறது. உங்கள் அன்புக்கு நெஞ்சார்ந்த நன்றி.\n\nநன்றியுடன்,\n{{organization_name}}',
  },
};

/** A key for a new festival from its English name ("Onam Festival" → "onam_festival"). */
export function festivalKeyFrom(name: string): string {
  return name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'festival';
}

const isoDay = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000;
/** Whole days from today to a date (both YYYY-MM-DD, IST). */
export const daysUntilDate = (date: string, today: string) => Math.round(isoDay(date) - isoDay(today));

/**
 * A festival's date in one year: the stored date, else its fixed day (1 Jan, 26 Jan, 15 Aug,
 * 25 Dec). Other festivals are never calculated or guessed.
 */
export function festivalDateIn(f: Festival, year: number, dates: FestivalDate[]): FestivalDate | null {
  const stored = dates.find((d) => d.festival_id === f.id && d.year === year);
  if (stored) return stored;
  if (f.fixed_date && /^\d{2}-\d{2}$/.test(f.fixed_date)) return { festival_id: f.id, year, date: `${year}-${f.fixed_date}`, confirmed: true };
  return null;
}

export type FestivalDateStatus = 'dated' | 'set_date' | 'confirm_date';

export interface FestivalOccurrence {
  festival: Festival;
  /** The festival's year that wishes are sent for ({{year}} and the Sent ✓ status). */
  year: number;
  date: string | null;
  daysLeft: number | null;
  /** set_date: never had a date; confirm_date: had one in an earlier year, this year's is not confirmed yet. */
  status: FestivalDateStatus;
}

/**
 * The festival's next date from today (this year, else next year). With none, the year is
 * next year once this year's date has passed or next year's dates are being entered, else this year.
 */
export function nextOccurrence(f: Festival, dates: FestivalDate[], today: string): FestivalOccurrence {
  const ty = Number(today.slice(0, 4));
  for (const year of [ty, ty + 1]) {
    const d = festivalDateIn(f, year, dates);
    if (d && d.date >= today) return { festival: f, year, date: d.date, daysLeft: daysUntilDate(d.date, today), status: d.confirmed ? 'dated' : 'confirm_date' };
  }
  // No date: this year's is passed, or next year's dates are already being entered → next year.
  const passedThisYear = !!festivalDateIn(f, ty, dates);
  const planningNextYear = dates.some((d) => d.year === ty + 1);
  const year = passedThisYear || planningNextYear ? ty + 1 : ty;
  const hadDate = dates.some((d) => d.festival_id === f.id && d.year < year);
  return { festival: f, year, date: null, daysLeft: null, status: hadDate ? 'confirm_date' : 'set_date' };
}

/** Festival cards: dated ones first by date, then the ones still needing a date (by order). */
export function sortOccurrences(list: FestivalOccurrence[]): FestivalOccurrence[] {
  return [...list].sort((a, b) => {
    if (a.date && b.date) return a.date.localeCompare(b.date);
    if (a.date) return -1;
    if (b.date) return 1;
    return a.festival.sort_order - b.festival.sort_order || a.festival.name_en.localeCompare(b.festival.name_en);
  });
}

/** Dashboard: festivals from 3 days before to the day itself. */
export function festivalsDueSoon(list: FestivalOccurrence[], withinDays = 3): FestivalOccurrence[] {
  return sortOccurrences(list).filter((o) => o.festival.is_active && o.daysLeft != null && o.daysLeft >= 0 && o.daysLeft <= withinDays);
}

export const DATE_STATUS_LABELS: Record<Exclude<FestivalDateStatus, 'dated'>, string> = {
  set_date: 'Set date · தேதியை அமைக்கவும்',
  confirm_date: 'Confirm date · தேதியை உறுதிப்படுத்தவும்',
};

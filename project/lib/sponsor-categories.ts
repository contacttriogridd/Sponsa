/**
 * Sponsors by category and by person (16 Dec 2026, C2): for Birthday, Child
 * Birthday, Wedding Anniversary, Death Anniversary and Other Events, every
 * person with a saved occasion of that kind, under their sponsor. The
 * categories come from lib/event-categories (no names or dates here). Pure.
 */

import { EVENT_TABS, eventCategoryOf, type EventCategory } from '@/lib/event-categories';
import type { SpecialOccasion } from '@/lib/types';

export interface CategoryPerson {
  /** Whose occasion it is (the sponsor themself, or a family member). */
  name: string;
  relation: string | null;
  sponsorId: string;
  sponsorName: string;
}

export interface CategoryGroup {
  key: EventCategory;
  label: string;
  people: CategoryPerson[];
}

type CatSponsor = { id: string; full_name: string };
type CatOccasion = Pick<SpecialOccasion, 'sponsor_id' | 'person_name' | 'relationship' | 'active'> & Parameters<typeof eventCategoryOf>[0];

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Every category (in the Sponsors page tab order) with its people. Only the
 * given sponsors count; one person is listed once per category, by name.
 */
export function peopleByCategory(sponsors: CatSponsor[], occasions: CatOccasion[]): CategoryGroup[] {
  const byId = new Map(sponsors.map((s) => [s.id, s]));
  const groups = EVENT_TABS.filter((t) => t.key !== 'all').map((t) => ({ key: t.key as EventCategory, label: t.label, people: [] as CategoryPerson[], seen: new Set<string>() }));
  const byKey = new Map(groups.map((g) => [g.key, g]));
  for (const o of occasions) {
    if (o.active === false) continue;
    const sponsor = byId.get(o.sponsor_id);
    if (!sponsor) continue;
    const name = (o.person_name || '').trim() || sponsor.full_name;
    const g = byKey.get(eventCategoryOf(o as SpecialOccasion))!;
    const key = `${sponsor.id}|${norm(name)}`;
    if (g.seen.has(key)) continue;
    g.seen.add(key);
    const rel = (o.relationship || '').trim();
    g.people.push({ name, relation: rel && rel.toLowerCase() !== 'self' ? rel : null, sponsorId: sponsor.id, sponsorName: sponsor.full_name });
  }
  return groups.map((g) => ({
    key: g.key,
    label: g.label,
    people: g.people.sort((a, b) => a.name.localeCompare(b.name) || a.sponsorName.localeCompare(b.sponsorName)),
  }));
}

/** Count per category key, for the Sponsors page tabs. */
export function categoryCounts(groups: CategoryGroup[]): Record<string, number> {
  return Object.fromEntries(groups.map((g) => [g.key, g.people.length]));
}

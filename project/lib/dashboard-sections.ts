/**
 * Dashboard sections, in the order they are shown. To show or hide a section,
 * change `visible` here; the dashboard reads only this list. Hiding a section
 * only hides it: its data is not deleted. Pure, so it can be tested.
 *
 * `group`: consecutive visible sections with the same group share one row
 * (two columns on wide screens).
 */

export type DashboardSectionId =
  | 'calendar-warning'
  | 'today-reminders'
  | 'monthly-requests'
  | 'festival-due'
  | 'reminders-due-card'
  | 'dates-board'
  | 'stats'
  | 'sponsor-breakdown'
  | 'upcoming-past'
  | 'follow-ups'
  | 'recent-donations'
  | 'star-days'
  | 'observances';

export interface DashboardSection {
  id: DashboardSectionId;
  label: string;
  visible: boolean;
  group?: string;
}

export const DASHBOARD_SECTIONS: DashboardSection[] = [
  { id: 'calendar-warning', label: 'Calendar coverage warning', visible: true },
  { id: 'today-reminders', label: "Today's reminders", visible: true },
  { id: 'monthly-requests', label: 'Monthly sponsorship requests (1st–3rd)', visible: true },
  // 30 Dec 2026: the next festival, from 3 days before, with "Send wishes".
  { id: 'festival-due', label: 'Festival wishes due', visible: true },
  { id: 'reminders-due-card', label: 'Reminders due today', visible: true },
  // 16–17 Dec 2026 (C4, C11): Reminders Due (Overdue, "Send all due") is not on the dashboard at all.
  // Monthly dues are in Donations → Dues and on the Monthly Sponsors page.
  { id: 'dates-board', label: 'Sponsor dates', visible: true },
  { id: 'stats', label: 'Totals', visible: true },
  // 26 Dec 2026: removed from the dashboard at the client's request; it stays on the Sponsors page.
  { id: 'sponsor-breakdown', label: 'Sponsors by category', visible: false },
  // 20 Dec 2026 (C12): "Not paid this month" is not on the dashboard; it is Donations → Sponsors who have not given.
  // 20 Dec 2026 (C14): the Past list is gone; this section shows upcoming dates only.
  { id: 'upcoming-past', label: 'Upcoming dates', visible: true, group: 'middle' },
  // 16 Dec 2026 (C5, C6): hidden by default.
  { id: 'follow-ups', label: 'Follow-ups', visible: false, group: 'middle' },
  { id: 'recent-donations', label: 'Recent donations', visible: false, group: 'middle' },
  { id: 'star-days', label: 'Star days this week', visible: true, group: 'calendar' },
  { id: 'observances', label: 'Observances this month and next (calendar card)', visible: true, group: 'calendar' },
];

export function isSectionVisible(id: DashboardSectionId, sections: DashboardSection[] = DASHBOARD_SECTIONS): boolean {
  return sections.find((s) => s.id === id)?.visible === true;
}

/** Visible top-level sections in order, with consecutive same-group sections joined into one row. */
export function dashboardRows(sections: DashboardSection[] = DASHBOARD_SECTIONS): DashboardSectionId[][] {
  const rows: { group?: string; ids: DashboardSectionId[] }[] = [];
  for (const s of sections) {
    if (!s.visible) continue;
    const last = rows[rows.length - 1];
    if (s.group && last && last.group === s.group) last.ids.push(s.id);
    else rows.push({ group: s.group, ids: [s.id] });
  }
  return rows.map((r) => r.ids);
}

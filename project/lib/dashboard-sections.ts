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
  | 'reminders-due-card'
  | 'due-reminders'
  | 'due-overdue'
  | 'due-send-all'
  | 'dates-board'
  | 'stats'
  | 'sponsor-breakdown'
  | 'unpaid-monthly'
  | 'upcoming-past'
  | 'follow-ups'
  | 'recent-donations'
  | 'star-days'
  | 'observances';

export interface DashboardSection {
  id: DashboardSectionId;
  label: string;
  visible: boolean;
  /** Parts of another section (shown inside it, not as a block of their own). */
  partOf?: DashboardSectionId;
  group?: string;
}

export const DASHBOARD_SECTIONS: DashboardSection[] = [
  { id: 'calendar-warning', label: 'Calendar coverage warning', visible: true },
  { id: 'today-reminders', label: "Today's reminders", visible: true },
  { id: 'monthly-requests', label: 'Monthly sponsorship requests (1st–3rd)', visible: true },
  { id: 'reminders-due-card', label: 'Reminders due today', visible: true },
  { id: 'due-reminders', label: 'Reminders Due (Today / This week)', visible: true },
  // 16 Dec 2026 (C4): no overdues on the dashboard; monthly dues are on the Monthly Sponsors page.
  { id: 'due-overdue', label: 'Reminders Due: Overdue', visible: false, partOf: 'due-reminders' },
  { id: 'due-send-all', label: 'Reminders Due: Send all due', visible: false, partOf: 'due-reminders' },
  { id: 'dates-board', label: 'Sponsor dates', visible: true },
  { id: 'stats', label: 'Totals', visible: true },
  { id: 'sponsor-breakdown', label: 'Sponsors by category', visible: true },
  { id: 'unpaid-monthly', label: 'Monthly sponsors not paid this month', visible: true },
  { id: 'upcoming-past', label: 'Upcoming and past dates', visible: true, group: 'middle' },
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
    if (!s.visible || s.partOf) continue;
    const last = rows[rows.length - 1];
    if (s.group && last && last.group === s.group) last.ids.push(s.id);
    else rows.push({ group: s.group, ids: [s.id] });
  }
  return rows.map((r) => r.ids);
}

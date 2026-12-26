/**
 * Activity log and Recycle bin (migration 00037): readable text for log
 * entries and deleted records. Pure, so it can be tested.
 */

export const TABLE_LABELS: Record<string, string> = {
  sponsors: 'Sponsor', monthly_sponsors: 'Monthly sponsor', family_members: 'Family member', monthly_family_members: 'Family member',
  special_occasions: 'Occasion', donations: 'Donation', sponsorship_plans: 'Sponsorship plan', organization_settings: 'Settings',
  message_templates: 'Template', app_users: 'User', monthly_observances: 'Calendar date', special_day_types: 'Special day type',
  occasion_types: 'Occasion type', sponsorship_requests: 'Sponsorship', monthly_payments: 'Monthly payment', interactions: 'Note', tasks: 'Follow-up',
};

export const tableLabel = (t: string | null | undefined) => (t && TABLE_LABELS[t]) || t || 'Record';

export interface AuditEntry {
  id: string;
  user_name: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  summary: string | null;
  details: {
    changed?: Record<string, { from: unknown; to: unknown }> | null;
    /** Moves (migration 00040): the lists, the other record, what was carried / kept. */
    from?: string; to?: string; target_id?: string; source_id?: string;
    kept?: string[] | null; carried?: string[] | null; donations_kept?: number;
  } | null;
  created_at: string;
}

const FIELD_LABELS: Record<string, string> = {
  full_name: 'name', name: 'name', phone: 'phone', whatsapp: 'WhatsApp', monthly_amount: 'monthly amount', amount: 'amount',
  status: 'status', payment_day: 'payment day', deleted_at: 'deleted', donation_date: 'date', received: 'received',
  override_date: 'moved to', is_hidden: 'hidden', note: 'note', role: 'role', active: 'active', body: 'text',
  occasion_type_key: 'category', occasion_type: 'event type', sponsor_category: 'category', reminder_recurrence: 'monthly reminder',
  occasion_date: 'date', sponsorship_amount: 'amount', address: 'address', dob: 'date of birth',
};

const show = (v: unknown): string => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'object') return 'updated';
  const s = String(v);
  return s.length > 40 ? `${s.slice(0, 37)}…` : s;
};

/** "phone: 98… → 97…; status: active → paused" (at most four fields). */
export function changeSummary(e: Pick<AuditEntry, 'details'>): string {
  const changed = e.details?.changed;
  if (!changed) return '';
  const keys = Object.keys(changed);
  const parts = keys.slice(0, 4).map((k) => `${FIELD_LABELS[k] || k.replace(/_/g, ' ')}: ${show(changed[k].from)} → ${show(changed[k].to)}`);
  return parts.join('; ') + (keys.length > 4 ? ` (+${keys.length - 4} more)` : '');
}

/** "Udhaya added Sponsor “Ravi Kumar”". */
export function activityLine(e: Pick<AuditEntry, 'user_name' | 'action' | 'entity_type' | 'summary'>): string {
  const who = e.user_name || 'System';
  const what = tableLabel(e.entity_type);
  return `${who} ${e.action} ${what}${e.summary ? ` “${e.summary}”` : ''}`;
}

const LIST_NAMES: Record<string, string> = { sponsors: 'Sponsors', monthly_sponsors: 'Monthly Sponsors' };
const listName = (t: string | undefined) => (t && LIST_NAMES[t]) || 'the other list';

/**
 * One line for a sponsor's History (26 Dec 2026): moves, deletes and restores in words,
 * everything else as in the Activity log.
 */
export function historyLine(e: Pick<AuditEntry, 'user_name' | 'action' | 'entity_type' | 'summary' | 'details'>): string {
  const who = e.user_name || 'System';
  const name = e.summary ? ` “${e.summary}”` : '';
  const d = e.details || {};
  switch (e.action) {
    case 'moved': return `${who} moved${name} from ${listName(d.from)} to ${listName(d.to)}`;
    case 'moved in': return `${who} moved${name} here from ${listName(d.from)}`;
    case 'moved back': return `${who} moved${name} back here from ${listName(d.from)}`;
    case 'deleted': return d.donations_kept != null
      ? `${who} deleted ${tableLabel(e.entity_type)}${name} (${d.donations_kept} donation${d.donations_kept === 1 ? '' : 's'} kept)`
      : activityLine(e);
    default: return activityLine(e);
  }
}

export interface DeletedRecord {
  id: number;
  batch: number;
  table_name: string;
  record_id: string | null;
  label: string | null;
  deleted_at: string;
  deleted_by_name: string | null;
  restored_at: string | null;
}

export interface DeletedBatch {
  batch: number;
  /** The record that was deleted (the first one by parent order); the rest went with it. */
  main: DeletedRecord;
  alsoRemoved: Record<string, number>;
  restored: boolean;
}

const ORDER = ['sponsors', 'monthly_sponsors', 'family_members', 'monthly_family_members', 'special_occasions', 'sponsorship_requests', 'sponsorship_plans', 'donations', 'monthly_payments', 'interactions', 'tasks'];
const rank = (t: string) => { const i = ORDER.indexOf(t); return i < 0 ? 99 : i; };

/** One row per delete, newest first: what was deleted and what went with it. */
export function groupDeleted(rows: DeletedRecord[]): DeletedBatch[] {
  const by = new Map<number, DeletedRecord[]>();
  for (const r of rows) by.set(r.batch, [...(by.get(r.batch) || []), r]);
  return Array.from(by.entries()).map(([batch, list]) => {
    const sorted = [...list].sort((a, b) => rank(a.table_name) - rank(b.table_name) || a.id - b.id);
    const main = sorted[0];
    const alsoRemoved: Record<string, number> = {};
    for (const r of sorted.slice(1)) alsoRemoved[tableLabel(r.table_name)] = (alsoRemoved[tableLabel(r.table_name)] || 0) + 1;
    return { batch, main, alsoRemoved, restored: list.every((r) => !!r.restored_at) };
  }).sort((a, b) => b.main.deleted_at.localeCompare(a.main.deleted_at));
}

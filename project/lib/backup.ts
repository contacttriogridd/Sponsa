/**
 * Full data backup: every business table, as one JSON file (and record counts
 * to compare before / after a migration). Pure parts only; the download lives
 * in components/settings/BackupCard.
 */

/** Tables in the backup. Missing ones (older databases) are skipped. */
export const BACKUP_TABLES = [
  'sponsors', 'family_members', 'special_occasions', 'occasion_types',
  'monthly_sponsors', 'monthly_family_members', 'monthly_payments',
  'donations', 'sponsorship_requests', 'sponsorship_reminders',
  'monthly_sponsorship_requests', 'monthly_due_reminders', 'sponsorship_plans', 'due_reminders', 'reminders', 'tasks', 'interactions',
  'message_templates', 'event_wish_templates', 'festivals', 'festival_templates', 'festival_dates', 'festival_opt_outs',
  'monthly_observances', 'organization_settings', 'message_logs', 'notifications',
] as const;

export interface BackupFile {
  app: 'VP Trust Sponsa';
  created_at: string;
  counts: Record<string, number | null>;
  tables: Record<string, unknown[]>;
  /** Tables that could not be read (missing, or not allowed for this user). */
  errors: Record<string, string>;
}

export function backupFileName(nowIso: string): string {
  return `vp-trust-backup-${nowIso.slice(0, 16).replace(/[:T]/g, '-')}.json`;
}

export function summarizeBackup(b: Pick<BackupFile, 'counts'>): string {
  return Object.entries(b.counts).filter(([, n]) => n != null).map(([t, n]) => `${t}: ${n}`).join('\n');
}

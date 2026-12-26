'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { notifyDrawerDataChanged } from '@/lib/drawer-store';
import { deleteSponsor, donationCount } from '@/lib/sponsor-actions-store';
import { ACTION_LABELS, type SponsorKind } from '@/lib/sponsor-move';

interface DeleteSponsorDialogProps {
  /** Sponsors (default) or Monthly Sponsors. */
  kind?: SponsorKind;
  sponsor: { id: string; full_name: string } | null;
  onOpenChange: (open: boolean) => void;
  onDeleted: (sponsorId: string) => void;
}

/**
 * Delete (26 Dec 2026): a soft delete (deleted_at, migration 00040). The sponsor leaves every
 * list, dropdown, count and dashboard card and their reminders stop; donations stay in
 * Donations and reports under their name. An Admin can restore them from Settings →
 * Deleted sponsors. Admin only, checked by the database too.
 */
export function DeleteSponsorDialog({ kind = 'sponsor', sponsor, onOpenChange, onDeleted }: DeleteSponsorDialogProps) {
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!sponsor) return;
    let cancelled = false;
    setCount(null); setError('');
    donationCount(kind, sponsor.id).then((n) => { if (!cancelled) setCount(n); });
    return () => { cancelled = true; };
  }, [sponsor, kind]);

  async function handleDelete() {
    if (!sponsor) return;
    setBusy(true); setError('');
    try {
      await deleteSponsor(kind, sponsor.id);
      toast.success(`${sponsor.full_name} deleted. An Admin can restore them from Settings → Deleted sponsors.`);
      notifyDrawerDataChanged();
      onDeleted(sponsor.id);
      onOpenChange(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!sponsor} onOpenChange={(open) => { if (!busy) onOpenChange(open); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-5 w-5 shrink-0" />Delete sponsor? · நீக்கவா?
          </DialogTitle>
          <DialogDescription className="break-words">
            <strong className="text-foreground">{sponsor?.full_name}</strong> will be removed from {kind === 'monthly' ? 'Monthly Sponsors' : 'Sponsors'}, every list, count and dashboard card, and their reminders stop.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-lg bg-muted px-3 py-2 text-sm">
          {count === null ? <span className="text-muted-foreground">Checking donations…</span>
            : count === 0 ? 'No donations are linked to this sponsor.'
              : <>Linked donations: <strong>{count}</strong>. They stay in Donations and reports under this name, so totals do not change.</>}
        </div>
        <p className="text-xs text-muted-foreground">An Admin can restore this sponsor, with their family, events and reminders, from Settings → Deleted sponsors.</p>

        {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}

        <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
          <Button variant="outline" className="h-11" disabled={busy} onClick={() => onOpenChange(false)}>{ACTION_LABELS.cancel}</Button>
          <Button variant="destructive" className="h-11" disabled={busy || count === null} onClick={handleDelete}>
            <Trash2 className="h-4 w-4 mr-2" />{busy ? 'Deleting…' : ACTION_LABELS.delete}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

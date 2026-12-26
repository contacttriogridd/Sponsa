'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { ArrowRightLeft, Edit, MoreVertical, Tags, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { SponsorForm } from '@/components/shared/SponsorForm';
import { MonthlySponsorForm } from '@/components/monthly/MonthlySponsorForm';
import { MoveSponsorDialog } from '@/components/shared/MoveSponsorDialog';
import { ChangeCategoryDialog } from '@/components/shared/ChangeCategoryDialog';
import { DeleteSponsorDialog } from '@/components/shared/DeleteSponsorDialog';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { notifyDrawerDataChanged } from '@/lib/drawer-store';
import { ACTION_LABELS, moveLabel, type SponsorKind } from '@/lib/sponsor-move';
import type { MoveResult } from '@/lib/sponsor-actions-store';
import type { MonthlySponsor, Sponsor } from '@/lib/types';
import { cn } from '@/lib/utils';

export type SponsorActionEvent =
  | { type: 'edited' }
  | { type: 'moved'; result: MoveResult }
  | { type: 'category' }
  | { type: 'deleted' };

interface SponsorActionsMenuProps {
  kind: SponsorKind;
  id: string;
  name: string;
  /** Use the page's own Edit form; otherwise the menu opens the Add form filled in. */
  onEdit?: () => void;
  /** Page-specific items shown above the sponsor actions. */
  children?: ReactNode;
  onChanged?: (e: SponsorActionEvent) => void;
  className?: string;
}

/** Staff and Admin can edit, move and change category; only an Admin can delete (same rule as before). */
export function useSponsorPermissions() {
  const { appUser } = useAuth();
  const role = appUser?.role;
  return { canEdit: role === 'admin' || role === 'collector' || role === 'staff', isAdmin: role === 'admin' };
}

/**
 * ⋮ menu for a sponsor on Sponsors, Monthly Sponsors and the detail views (26 Dec 2026):
 * Edit · Move to the other list · Change category · Delete. Owns its windows; lists
 * refresh through notifyDrawerDataChanged, without a page reload.
 */
export function SponsorActionsMenu({ kind, id, name, onEdit, children, onChanged, className }: SponsorActionsMenuProps) {
  const { canEdit, isAdmin } = useSponsorPermissions();
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState(false);
  const [category, setCategory] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (!canEdit && !children) return null;
  const item = 'min-h-11 gap-2 py-2.5';

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className={cn('h-10 w-10 shrink-0', className)} aria-label={`${ACTION_LABELS.menu}: ${name}`}>
            <MoreVertical className="h-5 w-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-2rem)]">
          {children}
          {children && canEdit && <DropdownMenuSeparator />}
          {canEdit && (
            <>
              <DropdownMenuItem className={item} onClick={() => (onEdit ? onEdit() : setEditing(true))}><Edit className="h-4 w-4 shrink-0" />{ACTION_LABELS.edit}</DropdownMenuItem>
              <DropdownMenuItem className={item} onClick={() => setMoving(true)}><ArrowRightLeft className="h-4 w-4 shrink-0" /><span className="whitespace-normal">{moveLabel(kind)}</span></DropdownMenuItem>
              <DropdownMenuItem className={item} onClick={() => setCategory(true)}><Tags className="h-4 w-4 shrink-0" />{ACTION_LABELS.category}</DropdownMenuItem>
            </>
          )}
          {isAdmin && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className={cn(item, 'text-destructive focus:text-destructive')} onClick={() => setDeleting(true)}><Trash2 className="h-4 w-4 shrink-0" />{ACTION_LABELS.delete}</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {editing && <EditSponsorDialog kind={kind} id={id} onClose={(saved) => { setEditing(false); if (saved) { notifyDrawerDataChanged(); onChanged?.({ type: 'edited' }); } }} />}
      <MoveSponsorDialog target={moving ? { from: kind, id } : null} onOpenChange={setMoving} onMoved={(result) => onChanged?.({ type: 'moved', result })} />
      <ChangeCategoryDialog target={category ? { kind, id } : null} onOpenChange={setCategory}
        onMoveInstead={kind === 'monthly' ? () => setMoving(true) : undefined} onChanged={() => onChanged?.({ type: 'category' })} />
      <DeleteSponsorDialog kind={kind} sponsor={deleting ? { id, full_name: name } : null} onOpenChange={setDeleting} onDeleted={() => onChanged?.({ type: 'deleted' })} />
    </>
  );
}

/** Edit: the existing Add form with every saved detail (family members and events included); saves the same record. */
export function EditSponsorDialog({ kind, id, onClose }: { kind: SponsorKind; id: string; onClose: (saved: boolean) => void }) {
  const [row, setRow] = useState<Sponsor | MonthlySponsor | null>(null);
  useEffect(() => {
    supabase.from(kind === 'sponsor' ? 'sponsors' : 'monthly_sponsors').select('*').eq('id', id).single()
      .then(({ data }) => setRow((data || null) as Sponsor | MonthlySponsor | null));
  }, [kind, id]);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(false); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>{kind === 'sponsor' ? 'Edit Sponsor · திருத்து' : 'Edit Monthly Sponsor · திருத்து'}</DialogTitle></DialogHeader>
        {!row ? <p className="text-sm text-muted-foreground py-6 text-center">Loading…</p>
          : kind === 'sponsor'
            ? <SponsorForm sponsor={row as Sponsor} onSaved={() => onClose(true)} onCancel={() => onClose(false)} />
            : <MonthlySponsorForm sponsor={row as MonthlySponsor} onSaved={() => onClose(true)} onCancel={() => onClose(false)} />}
      </DialogContent>
    </Dialog>
  );
}

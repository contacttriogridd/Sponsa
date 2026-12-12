'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RecordDonationButton } from '@/components/shared/RecordDonationDialog';
import { formatCurrency, formatDate } from '@/lib/constants';
import { isForMember } from '@/lib/donation-masters';
import { reasonLabel } from '@/lib/donation-purpose';
import type { Donation } from '@/lib/types';
import { cn } from '@/lib/utils';

/**
 * On a family member's card: "Record donation" (head and member filled in)
 * and the member's own donation history (donations listing this member).
 */
export function MemberDonations({ memberId, memberName, headId, headName, headType, donations, onSaved }: {
  memberId: string;
  memberName: string;
  headId: string;
  headName: string;
  headType: 'regular' | 'monthly';
  donations: Donation[];
  onSaved?: (d: Donation) => void;
}) {
  const [open, setOpen] = useState(false);
  const mine = donations.filter((d) => isForMember(d, memberId));
  const total = mine.reduce((s, d) => s + (Number(d.amount) || 0), 0);
  return (
    <div className="mt-3 border-t border-border pt-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="ghost" size="sm" className="px-2" onClick={() => setOpen((o) => !o)} aria-expanded={open} disabled={!mine.length}>
          <ChevronDown className={cn('h-4 w-4 mr-1 transition-transform', open && 'rotate-180')} />
          Donations ({mine.length}){total > 0 ? ` · ${formatCurrency(total)}` : ''}
        </Button>
        <span className="ml-auto">
          <RecordDonationButton
            size="sm"
            variant="outline"
            label="Record donation"
            preset={{ sponsorType: headType, sponsorId: headId, sponsorName: headName, familyMemberIds: [memberId] }}
            onSaved={onSaved}
          />
        </span>
      </div>
      {open && (
        <ul className="mt-2 space-y-1.5 text-sm">
          {mine.map((d) => (
            <li key={d.id} className="flex items-start justify-between gap-3 rounded-md bg-muted/50 px-3 py-2">
              <span className="min-w-0 break-words">
                <span className="font-medium">{reasonLabel(d) || 'Donation'}</span>
                <span className="block text-xs text-muted-foreground">
                  {formatDate(d.occasion_date || d.donation_date)}
                  {(d.family_member_ids?.length || 0) > 1 ? ` · with ${d.in_name_of?.replace(memberName, '').replace(/^\s*(&|,)\s*|\s*(&|,)\s*$/g, '').trim() || 'others'}` : ''}
                </span>
              </span>
              <span className="font-semibold shrink-0">{formatCurrency(Number(d.amount))}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

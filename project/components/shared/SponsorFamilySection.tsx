'use client';

import { useCallback, useEffect, useState } from 'react';
import { Edit, Plus, Users } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { FamilyMemberForm } from '@/components/shared/FamilyMemberForm';
import { supabase } from '@/lib/supabase/client';
import { formatDateShort } from '@/lib/constants';
import type { FamilyMember } from '@/lib/types';

/**
 * Family members inside the Edit Sponsor form (26 Dec 2026): the saved members, each
 * editable in place with the existing family member form, and Add. Saves straight away,
 * like the Monthly Sponsor form's family section.
 */
export function SponsorFamilySection({ sponsorId }: { sponsorId: string }) {
  const [members, setMembers] = useState<FamilyMember[] | null>(null);
  const [editing, setEditing] = useState<FamilyMember | 'new' | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from('family_members').select('*').eq('sponsor_id', sponsorId).order('full_name');
    setMembers(((data || []) as (FamilyMember & { active?: boolean; deleted_at?: string | null })[]).filter((m) => m.active !== false && !m.deleted_at));
  }, [sponsorId]);
  useEffect(() => { load(); }, [load]);

  return (
    <Card className="p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-sm text-muted-foreground uppercase tracking-wide inline-flex items-center gap-2">
          <Users className="h-4 w-4" />Family members · குடும்பத்தினர் {members ? `(${members.length})` : ''}
        </h3>
        {editing === null && (
          <Button type="button" variant="outline" size="sm" className="h-10" onClick={() => setEditing('new')}><Plus className="h-4 w-4 mr-1.5" />Add</Button>
        )}
      </div>
      {editing === 'new' && (
        <div className="rounded-lg border border-border p-3">
          <FamilyMemberForm sponsorId={sponsorId} onSaved={() => { setEditing(null); load(); }} onCancel={() => setEditing(null)} />
        </div>
      )}
      {members === null ? <p className="text-sm text-muted-foreground">Loading…</p> : members.length === 0 && editing !== 'new' ? (
        <p className="text-sm text-muted-foreground">No family members yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {members.map((m) => (
            <li key={m.id} className="py-2">
              {editing !== null && editing !== 'new' && editing.id === m.id ? (
                <div className="rounded-lg border border-border p-3">
                  <FamilyMemberForm sponsorId={sponsorId} member={m} onSaved={() => { setEditing(null); load(); }} onCancel={() => setEditing(null)} />
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium break-words">{m.full_name}</div>
                    <div className="text-xs text-muted-foreground">{m.relationship}{m.dob ? ` · ${formatDateShort(m.dob)}` : ''}</div>
                  </div>
                  <Button type="button" variant="ghost" size="icon" className="h-10 w-10" aria-label={`Edit ${m.full_name}`} onClick={() => setEditing(m)} disabled={editing !== null}>
                    <Edit className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

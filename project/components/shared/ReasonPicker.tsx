'use client';

import { useState } from 'react';
import { Check, ChevronsUpDown, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { reasonMeta, smartReasonLabel, type ReasonRow } from '@/lib/donation-masters';
import { useDonationMasters } from '@/lib/donation-masters-store';
import { cn } from '@/lib/utils';

interface Props {
  value: string;
  note: string;
  onChange: (key: string) => void;
  onNote: (note: string) => void;
  /** Relations of the chosen members, for "Daughter's Birthday". */
  relations: string[];
  /** Quick-pick chips (most used). */
  chips: ReasonRow[];
  /** The reason came from a saved occasion near today. */
  suggested?: boolean;
  suggestionText?: string;
}

/**
 * Reason for donation (required): a searchable list from Settings → Donation
 * Reasons, quick-pick chips, and the smart label shown in English and Tamil.
 * "Other" needs a note.
 */
export function ReasonPicker({ value, note, onChange, onNote, relations, chips, suggested, suggestionText }: Props) {
  const { reasons } = useDonationMasters();
  const [open, setOpen] = useState(false);
  const current = reasonMeta(value);
  const label = smartReasonLabel(value, relations);
  const needsNote = !!current?.needs_note;
  // A disabled reason stays shown on an old donation being edited.
  const list = current && !reasons.some((r) => r.key === current.key) ? [...reasons, current] : reasons;

  return (
    <div className="space-y-2">
      <Label>Reason for donation · நன்கொடைக்கான காரணம் <span className="text-destructive">*</span></Label>
      <div className="flex flex-wrap gap-1.5">
        {chips.map((r) => (
          <button
            key={r.key}
            type="button"
            onClick={() => onChange(r.key)}
            className={cn(
              'rounded-full border px-3 py-1 text-sm leading-snug text-left break-words max-w-full',
              value === r.key ? 'border-primary bg-primary/10 text-primary' : 'border-input text-muted-foreground hover:text-foreground',
            )}
          >
            {r.icon} {r.name_en}
          </button>
        ))}
      </div>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" role="combobox" aria-expanded={open} aria-label="Reason for donation" className="w-full justify-between h-auto min-h-10 py-2 font-normal">
            <span className="text-left break-words whitespace-normal">
              {current ? <>{current.icon} {current.name_en} · {current.name_ta}</> : <span className="text-muted-foreground">Search reasons…</span>}
            </span>
            <ChevronsUpDown className="h-4 w-4 opacity-50 shrink-0 ml-2" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] min-w-[16rem] p-0" align="start">
          <Command filter={(itemValue, search) => (itemValue.toLowerCase().includes(search.toLowerCase()) ? 1 : 0)}>
            <CommandInput placeholder="Type to search (English or தமிழ்)…" />
            <CommandList>
              <CommandEmpty>No reason found. Add one in Settings → Donation Reasons.</CommandEmpty>
              <CommandGroup>
                {list.map((r) => (
                  <CommandItem key={r.key} value={`${r.name_en} ${r.name_ta} ${r.key}`} onSelect={() => { onChange(r.key); setOpen(false); }}>
                    <Check className={cn('mr-2 h-4 w-4 shrink-0', value === r.key ? 'opacity-100' : 'opacity-0')} />
                    <span className="break-words">{r.icon} {r.name_en} · <span className="text-muted-foreground">{r.name_ta}</span></span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {label.en && (
        <p className="text-sm break-words">
          <span className="font-medium">{label.en}</span>
          {label.ta && <span className="text-muted-foreground"> ({label.ta})</span>}
          {suggested && <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200 px-2 py-0.5 text-[11px] align-middle"><Sparkles className="h-3 w-3" />Suggested</span>}
        </p>
      )}
      {suggested && suggestionText && <p className="text-xs text-muted-foreground break-words">{suggestionText}</p>}
      <Input
        value={note}
        onChange={(e) => onNote(e.target.value)}
        placeholder={needsNote ? 'What is the reason? *' : 'Note (optional), e.g. 60th birthday'}
        aria-label="Reason note"
        aria-required={needsNote}
      />
    </div>
  );
}

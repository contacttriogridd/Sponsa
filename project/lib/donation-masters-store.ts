'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import {
  applyDonationMasters, activeReasons, activeRelations, allReasons, masterKey,
  type ReasonRow, type RelationRow,
} from '@/lib/donation-masters';

let loaded: Promise<void> | null = null;
let windowDays = 15;
let version = 0;
const listeners = new Set<() => void>();

/**
 * Settings → Relations and Donation Reasons (migration 00038), loaded once
 * per page (again after an edit). Before the migration the built-in lists are used.
 */
export function ensureDonationMasters(force = false): Promise<void> {
  if (force || !loaded) {
    loaded = (async () => {
      const [rel, rea, org] = await Promise.all([
        supabase.from('relations').select('*'),
        supabase.from('donation_reasons').select('*'),
        supabase.from('organization_settings').select('*').limit(1).maybeSingle(),
      ]);
      applyDonationMasters(rel.error ? null : (rel.data as RelationRow[]), rea.error ? null : (rea.data as ReasonRow[]));
      const w = Number((org.data as Record<string, unknown> | null)?.suggestion_window_days);
      if (Number.isFinite(w) && w >= 0) windowDays = w;
      version += 1;
      listeners.forEach((l) => l());
    })().catch(() => undefined);
  }
  return loaded;
}

/** Days either side of today an occasion is suggested for (Settings; default 15). */
export const suggestionWindowDays = () => windowDays;

/** Re-renders when the masters load or change; returns the active lists. */
export function useDonationMasters(): { relations: RelationRow[]; reasons: ReasonRow[]; all: ReasonRow[]; windowDays: number; version: number } {
  const [, setV] = useState(version);
  useEffect(() => {
    const l = () => setV(version);
    listeners.add(l);
    ensureDonationMasters();
    return () => { listeners.delete(l); };
  }, []);
  return { relations: activeRelations(), reasons: activeReasons(), all: allReasons(), windowDays, version };
}

// ---------------------------------------------------------------- admin edits (RLS: admins only)

export async function loadMasterRows(): Promise<{ relations: RelationRow[]; reasons: ReasonRow[]; windowDays: number; orgId: string | null; ready: boolean }> {
  const [rel, rea, org] = await Promise.all([
    supabase.from('relations').select('*').order('sort_order'),
    supabase.from('donation_reasons').select('*').order('sort_order'),
    supabase.from('organization_settings').select('*').limit(1).maybeSingle(),
  ]);
  const o = (org.data || {}) as Record<string, unknown>;
  return {
    relations: (rel.data || []) as RelationRow[],
    reasons: (rea.data || []) as ReasonRow[],
    windowDays: Number(o.suggestion_window_days ?? 15),
    orgId: (o.id as string) || null,
    ready: !rel.error && !rea.error,
  };
}

/** A key for a new row, unique among the existing ones. */
export function newKey(name: string, taken: string[]): string {
  const base = masterKey(name) || 'item';
  let k = base;
  for (let i = 2; taken.includes(k); i++) k = `${base}_${i}`;
  return k;
}

export async function saveRelation(row: RelationRow, isNew: boolean): Promise<string | null> {
  const { builtin: _b, ...patch } = row;
  const { error } = isNew
    ? await supabase.from('relations').insert(patch)
    : await supabase.from('relations').update(patch).eq('key', row.key);
  if (!error) await ensureDonationMasters(true);
  return error ? error.message : null;
}

export async function saveReason(row: ReasonRow, isNew: boolean): Promise<string | null> {
  const { builtin: _b, ...patch } = row;
  const { error } = isNew
    ? await supabase.from('donation_reasons').insert(patch)
    : await supabase.from('donation_reasons').update(patch).eq('key', row.key);
  if (!error) await ensureDonationMasters(true);
  return error ? error.message : null;
}

/** Saves a new order (sort_order 1..n) for the given keys. */
export async function saveOrder(table: 'relations' | 'donation_reasons', keys: string[]): Promise<string | null> {
  const results = await Promise.all(keys.map((key, i) => supabase.from(table).update({ sort_order: i + 1 }).eq('key', key)));
  const err = results.find((r) => r.error)?.error;
  await ensureDonationMasters(true);
  return err ? err.message : null;
}

export async function saveSuggestionWindow(orgId: string, days: number): Promise<string | null> {
  const { error } = await supabase.from('organization_settings').update({ suggestion_window_days: days }).eq('id', orgId);
  if (!error) await ensureDonationMasters(true);
  return error ? error.message : null;
}

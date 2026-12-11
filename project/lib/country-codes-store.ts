'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { pickerCodes, type PickerCode } from '@/lib/phone';

let cached: PickerCode[] | null = null;
let loading: Promise<PickerCode[]> | null = null;
const listeners = new Set<(c: PickerCode[]) => void>();

function load(): Promise<PickerCode[]> {
  if (!loading) {
    loading = (async () => {
      const { data } = await supabase.from('organization_settings').select('*').limit(1).maybeSingle();
      cached = pickerCodes((data as { country_codes?: unknown } | null)?.country_codes ?? null);
      listeners.forEach((l) => l(cached!));
      return cached;
    })();
  }
  return loading;
}

/** After Settings saves a new list. */
export function setPickerCodes(codes: PickerCode[]) {
  cached = pickerCodes(codes);
  loading = Promise.resolve(cached);
  listeners.forEach((l) => l(cached!));
}

/** The phone picker's country list (Settings → Country codes), loaded once. */
export function usePickerCodes(): PickerCode[] {
  const [codes, setCodes] = useState<PickerCode[]>(cached || pickerCodes(null));
  useEffect(() => {
    listeners.add(setCodes);
    load().then(setCodes).catch(() => null);
    return () => { listeners.delete(setCodes); };
  }, []);
  return codes;
}

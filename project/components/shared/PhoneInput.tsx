'use client';

import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { FOREIGN_PHONE_ERROR, PHONE_INPUT_ERROR, normalizePhone, phoneFromParts, pickerCodeOf, pickerCodes, type PickerCode } from '@/lib/phone';
import { usePickerCodes } from '@/lib/country-codes-store';
import { cn } from '@/lib/utils';

interface PhoneInputProps {
  id?: string;
  /** Stored value (E.164 such as +919876543210 / +971501234567, or an older format). */
  value: string | null | undefined;
  /** The new value: E.164 once valid, otherwise "+<code><digits typed>" (so the form can block saving). */
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

const OTHER = 'other';

/** Country and number-without-code for a stored value. Unknown codes go to "Other" with the full +number. */
function split(value: string | null | undefined, codes: PickerCode[] = pickerCodes(null)): { country: string; local: string } {
  const v = (value || '').trim();
  if (!v) return { country: '91', local: '' };
  const n = normalizePhone(v);
  const code = n ? (codes.some((c) => c.code === n.country) ? n.country : pickerCodeOf(n.e164, codes)) : null;
  if (n && code) return { country: code, local: n.waDigits.slice(code.length) };
  if (n) return { country: OTHER, local: n.e164 };
  // Invalid as saved: show it so it can be corrected.
  return v.startsWith('+') ? { country: OTHER, local: v } : { country: '91', local: v.replace(/\D/g, '') };
}

function compose(country: string, local: string): string {
  const digits = local.replace(/\D/g, '');
  if (!digits) return '';
  if (country === OTHER) return normalizePhone(`+${digits}`)?.e164 ?? `+${digits}`;
  return phoneFromParts(country, digits)?.e164 ?? `+${country}${digits}`;
}

/**
 * Phone number field with a country-code selector: India (+91, default), UAE
 * (+971) and the Gulf (+966, +974, +968, +965, +973), or "Other" for any
 * +code. India needs a 10-digit mobile; other countries take 7–15 digits after
 * the code. Pasting a full "+971…" number switches the country automatically.
 */
export function PhoneInput({ id, value, onChange, placeholder, disabled, className }: PhoneInputProps) {
  const listed = usePickerCodes();
  const [country, setCountry] = useState(() => split(value).country);
  const [text, setText] = useState(() => split(value).local);
  const [touched, setTouched] = useState(false);

  // Follow outside changes (e.g. the form loading a record), but not our own edits.
  useEffect(() => {
    const current = compose(country, text);
    const incoming = normalizePhone(value)?.e164 ?? (value || '').trim();
    if (current !== incoming) {
      const s = split(value, listed);
      setCountry(s.country);
      setText(s.local);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // A saved number whose country was later taken off the list still shows its code.
  const codes = country === OTHER || listed.some((c) => c.code === country) ? listed : [...listed, { code: country, name: '', flag: '🌐' }];
  const composed = compose(country, text);
  const invalid = composed !== '' && !normalizePhone(composed);
  const error = country === '91' ? PHONE_INPUT_ERROR : FOREIGN_PHONE_ERROR;

  function emit(c: string, t: string) {
    onChange(compose(c, t));
  }

  function changeText(raw: string) {
    const trimmed = raw.trim();
    // A full international number pasted or typed with "+" / "00": pick its country.
    if (trimmed.startsWith('+') || (trimmed.replace(/\D/g, '').startsWith('00') && trimmed.replace(/\D/g, '').length > 6)) {
      const n = normalizePhone(trimmed);
      const code = n ? (codes.some((c) => c.code === n.country) ? n.country : pickerCodeOf(n.e164, codes)) : null;
      if (n && code) {
        const local = n.waDigits.slice(code.length);
        setCountry(code);
        setText(local);
        emit(code, local);
        return;
      }
      const next = `+${trimmed.replace(/\D/g, '').replace(/^00/, '')}`;
      setCountry(OTHER);
      setText(next);
      emit(OTHER, next);
      return;
    }
    const digits = raw.replace(/\D/g, '').slice(0, country === '91' ? 12 : 15);
    const next = country === OTHER && digits ? `+${digits}` : digits;
    setText(next);
    emit(country, next);
  }

  function changeCountry(c: string) {
    let t = text;
    if (c === OTHER && t && !t.startsWith('+')) t = `+${country === OTHER ? '' : country}${t.replace(/\D/g, '')}`;
    if (c !== OTHER && t.startsWith('+')) t = '';
    setCountry(c);
    setText(t);
    emit(c, t);
  }

  return (
    <div className={cn('space-y-1', className)}>
      <div
        className={cn(
          'flex rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2',
          invalid && touched && 'border-destructive',
          disabled && 'opacity-50'
        )}
      >
        <select
          aria-label="Country code"
          value={country}
          onChange={(e) => changeCountry(e.target.value)}
          disabled={disabled}
          className="shrink-0 rounded-l-md border-0 border-r border-input bg-muted/40 pl-2 pr-1 text-sm text-foreground focus:outline-none"
        >
          {codes.map((c) => (
            <option key={c.code} value={c.code}>
              {c.flag} +{c.code}
            </option>
          ))}
          <option value={OTHER}>🌐 Other</option>
        </select>
        <Input
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={text}
          onChange={(e) => changeText(e.target.value)}
          onBlur={() => setTouched(true)}
          placeholder={placeholder ?? (country === '91' ? '98765 43210' : country === OTHER ? '+44 20 7946 0958' : country === '971' ? '50 123 4567' : 'Mobile number')}
          disabled={disabled}
          maxLength={country === OTHER ? 17 : country === '91' ? 12 : 16}
          aria-invalid={invalid}
          className="min-w-0 border-0 focus-visible:ring-0 focus-visible:ring-offset-0 shadow-none"
        />
      </div>
      {invalid && touched && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

/** For a form's save: the stored value (E.164, or null when empty), or an error when the number is invalid. */
export function phoneForSave(value: string | null | undefined): { value: string | null; error: string | null } {
  const v = (value || '').trim();
  if (!v) return { value: null, error: null };
  const n = normalizePhone(v);
  if (n) return { value: n.e164, error: null };
  return { value: null, error: v.startsWith('+') && !v.startsWith('+91') ? FOREIGN_PHONE_ERROR : PHONE_INPUT_ERROR };
}

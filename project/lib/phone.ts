/**
 * The one phone normalizer for the whole app (pages, dialogs, API routes and
 * cron jobs). Default country India (+91); UAE and the Gulf supported.
 * Numbers are stored as E.164 ("+971501234567"); links use digits only.
 */

export interface NormalizedPhone {
  /** "+919876543210" / "+971501234567" — what is stored. */
  e164: string;
  /** "919876543210" — digits only, with the country code, for WhatsApp / sms: / tel: links and the WhatsApp API. */
  waDigits: string;
  /** "+91 98765 43210" / "+971 50 123 4567" — shown in the UI. */
  display: string;
  /** Country code without "+", e.g. "91", "971". */
  country: string;
}

/**
 * Country codes offered in the phone box (India and the Gulf), with the number
 * lengths after the code that are recognised even when written without "+"
 * (e.g. "971 50 123 4567"). Any other country works when typed with "+" or "00".
 */
export const COUNTRY_CODES: { code: string; name: string; flag: string; lengths: number[] }[] = [
  { code: '91', name: 'India', flag: '🇮🇳', lengths: [10] },
  { code: '971', name: 'UAE', flag: '🇦🇪', lengths: [8, 9] },
  { code: '966', name: 'Saudi Arabia', flag: '🇸🇦', lengths: [9] },
  { code: '974', name: 'Qatar', flag: '🇶🇦', lengths: [8] },
  { code: '968', name: 'Oman', flag: '🇴🇲', lengths: [8] },
  { code: '965', name: 'Kuwait', flag: '🇰🇼', lengths: [8] },
  { code: '973', name: 'Bahrain', flag: '🇧🇭', lengths: [8] },
  // Recognised only when written with "+" / "00" (their lengths overlap Indian numbers).
  { code: '1', name: 'USA / Canada', flag: '🇺🇸', lengths: [] },
  { code: '44', name: 'UK', flag: '🇬🇧', lengths: [] },
  { code: '65', name: 'Singapore', flag: '🇸🇬', lengths: [] },
  { code: '60', name: 'Malaysia', flag: '🇲🇾', lengths: [] },
];

/** "+971 50 123 4567": the code, then the number in readable groups. */
function displayFor(code: string, local: string): string {
  if (code === '91') return `+91 ${local.slice(0, 5)} ${local.slice(5)}`;
  const groups = local.length === 9 ? [2, 3, 4] : local.length === 8 ? [4, 4] : local.length === 10 ? [3, 3, 4] : [local.length];
  const parts: string[] = [];
  let i = 0;
  for (const g of groups) { parts.push(local.slice(i, i + g)); i += g; }
  if (i < local.length) parts.push(local.slice(i));
  return `+${code} ${parts.filter(Boolean).join(' ')}`;
}

const result = (code: string, local: string): NormalizedPhone => ({ e164: `+${code}${local}`, waDigits: `${code}${local}`, display: displayFor(code, local), country: code });

/** The known code a run of digits starts with (longest first: 971 before 9…). */
function knownCode(digits: string) {
  return [...COUNTRY_CODES].sort((a, b) => b.code.length - a.code.length).find((c) => digits.startsWith(c.code));
}

/**
 * The one phone normalizer for the whole app (pages, dialogs, API routes and
 * cron jobs), stored as E.164 (+<country code><number>). India (+91) is the default.
 *
 *   "98765 43210", "098765-43210", "+91 98765 43210", "919876543210",
 *   "0091 98765 43210"                        →  +919876543210
 *   "+971 50 123 4567", "00971501234567",
 *   "971 50 123 4567" (known code, no "+")    →  +971501234567
 *   any other "+<code>…" with 7–15 digits after a known code (8–15 in all) → kept
 *   anything else                             →  null (never guessed)
 *
 * The country code is never replaced: 91 is only added to a bare 10-digit
 * Indian mobile number.
 */
export function normalizePhone(input: string | number | null | undefined): NormalizedPhone | null {
  if (input == null) return null;
  // Drop invisible characters (zero-width spaces, direction marks, BOM, NBSP) first.
  const raw = String(input).replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\u00A0]/g, ' ').trim();
  if (!raw) return null;
  let digits = raw.replace(/\D/g, '');
  let international = raw.startsWith('+');
  if (digits.startsWith('00')) { digits = digits.slice(2); international = true; }
  if (!digits) return null;

  if (international) {
    if (digits.startsWith('91')) {
      const local = digits.slice(2);
      return local.length === 10 && /^[6-9]/.test(local) ? result('91', local) : null;
    }
    const known = knownCode(digits);
    if (known) {
      let local = digits.slice(known.code.length);
      if (local.startsWith('0')) local = local.slice(1); // "+971 0 50…": the trunk 0 is not dialled with the code
      return local.length >= 7 && local.length <= 15 && /^\d+$/.test(local) ? result(known.code, local) : null;
    }
    // A code we don't list: keep it as written if the length is plausible.
    return digits.length >= 8 && digits.length <= 15 ? { e164: `+${digits}`, waDigits: digits, display: `+${digits}`, country: '' } : null;
  }

  // No "+": an Indian mobile first (10 digits, or with the trunk 0 or 91 in front)…
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10 && /^[6-9]/.test(digits)) return result('91', digits);
  if (digits.length === 12 && /^91[6-9]/.test(digits)) return result('91', digits.slice(2));
  // …else a number already carrying a known country code (e.g. 971 + 9 digits).
  const known = knownCode(digits);
  if (known && known.code !== '91' && known.lengths.includes(digits.length - known.code.length)) {
    return result(known.code, digits.slice(known.code.length));
  }
  return null;
}

/**
 * A number entered with a chosen country (the phone box's country selector):
 * India needs a 10-digit mobile; others take 7–15 digits after the code.
 * A leading 0 (trunk prefix) is dropped. Null when invalid.
 */
export function phoneFromParts(country: string, local: string): NormalizedPhone | null {
  let d = (local || '').replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('00')) return normalizePhone(`+${d.slice(2)}`);
  if (d.startsWith(country) && d.length > country.length + 6 && country !== '91') d = d.slice(country.length); // pasted with the code
  if (d.startsWith('0')) d = d.slice(1);
  if (country === '91') {
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    return d.length === 10 && /^[6-9]/.test(d) ? result('91', d) : null;
  }
  return d.length >= 7 && d.length <= 15 ? result(country, d) : null;
}

export const isValidPhone = (input: string | null | undefined) => normalizePhone(input) !== null;

/** What is wrong with a number, for the "can't send" message: missing, invalid, or nothing. */
export function phoneProblem(input: string | null | undefined): 'missing' | 'invalid' | null {
  if (!input || !String(input).trim()) return 'missing';
  return normalizePhone(input) ? null : 'invalid';
}

export const INVALID_PHONE_MESSAGE = "This contact's phone number is invalid. Please update it.";
export const PHONE_INPUT_ERROR = 'Enter a valid 10-digit mobile number';
export const FOREIGN_PHONE_ERROR = 'Enter 7–15 digits after the country code';

/** Stored form (+91XXXXXXXXXX), or null when empty or invalid. */
export function toE164(input: string | null | undefined): string | null {
  return normalizePhone(input)?.e164 ?? null;
}

/** "+91 98765 43210", or the value as saved when it is not a valid number. */
export function displayPhone(input: string | null | undefined): string {
  return normalizePhone(input)?.display ?? (input || '').trim();
}

// ---------------------------------------------------------------- links
// Every WhatsApp / sms: / tel: link in the app comes from these. They return null
// for a missing or invalid number, so a link never opens WhatsApp's "Send to…"
// picker or a broken chat. Messages are encodeURIComponent-encoded, so Tamil
// text, ₹, emoji and line breaks survive.

/**
 * Click-to-chat link. Uses api.whatsapp.com/send rather than wa.me: wa.me
 * redirects there and, in that redirect, replaces emoji such as 🙏 with "�"
 * (seen on WhatsApp Web / Desktop). api.whatsapp.com/send opens the same chat
 * directly — the WhatsApp app on phones, WhatsApp Web / Desktop on computers —
 * with the message intact.
 */
export function buildWhatsAppLink(phone: string | null | undefined, message?: string | null): string | null {
  const n = normalizePhone(phone);
  if (!n) return null;
  const base = `https://api.whatsapp.com/send?phone=${n.waDigits}`;
  return message ? `${base}&text=${encodeURIComponent(message)}` : base;
}

export function buildSmsLink(phone: string | null | undefined, message?: string | null): string | null {
  const n = normalizePhone(phone);
  if (!n) return null;
  return message ? `sms:+${n.waDigits}?body=${encodeURIComponent(message)}` : `sms:+${n.waDigits}`;
}

export function buildCallLink(phone: string | null | undefined): string | null {
  const n = normalizePhone(phone);
  return n ? `tel:+${n.waDigits}` : null;
}

// ---------------------------------------------------------------- older helpers
// Kept for existing callers; both go through normalizePhone.

/** WhatsApp digits (91XXXXXXXXXX), or '' when missing or invalid — so "can I send?" checks fail safely. */
export function whatsappNumber(phone: string | null | undefined): string {
  return normalizePhone(phone)?.waDigits ?? '';
}

/** An Indian mobile number as 91XXXXXXXXXX, or null if it isn't one. */
export function normalizeIndianNumber(phone: string | null | undefined): string | null {
  const n = normalizePhone(phone);
  return n && n.waDigits.startsWith('91') && n.waDigits.length === 12 ? n.waDigits : null;
}

// ---------------------------------------------------------------- picker list (Settings → Country codes, migration 00037)

export interface PickerCode { code: string; name: string; flag: string }

/** The list saved in Settings, cleaned (digits 1–4, no repeats, India first); the built-in list when none is saved. */
export function pickerCodes(saved: unknown): PickerCode[] {
  const list = Array.isArray(saved) ? saved : null;
  const raw: PickerCode[] = list
    ? list.map((x) => ({
        code: String((x as PickerCode)?.code ?? '').replace(/\D/g, ''),
        name: String((x as PickerCode)?.name ?? '').trim(),
        flag: String((x as PickerCode)?.flag ?? '').trim() || '🌐',
      }))
    : COUNTRY_CODES.map(({ code, name, flag }) => ({ code, name, flag }));
  const seen = new Set<string>();
  const out = raw.filter((c) => /^\d{1,4}$/.test(c.code) && !seen.has(c.code) && seen.add(c.code));
  if (!out.some((c) => c.code === '91')) out.unshift({ code: '91', name: 'India', flag: '🇮🇳' });
  return [out.find((c) => c.code === '91')!, ...out.filter((c) => c.code !== '91')];
}

/** Which picker code a full +number belongs to (longest match), or null. */
export function pickerCodeOf(e164: string, codes: PickerCode[]): string | null {
  const digits = e164.replace(/\D/g, '');
  return [...codes].sort((a, b) => b.code.length - a.code.length).find((c) => digits.startsWith(c.code) && digits.length - c.code.length >= 7)?.code ?? null;
}

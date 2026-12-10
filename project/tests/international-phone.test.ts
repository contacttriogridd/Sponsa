import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildWhatsAppLink, buildSmsLink, displayPhone, normalizePhone, phoneFromParts, toE164 } from '@/lib/phone';

test('Indian numbers: bare 10 digits get +91, codes never doubled', () => {
  for (const v of ['98765 43210', '098765-43210', '+91 98765 43210', '919876543210', '0091 98765 43210', '+919876543210']) {
    assert.equal(toE164(v), '+919876543210', v);
  }
  assert.equal(buildWhatsAppLink('98765 43210'), 'https://api.whatsapp.com/send?phone=919876543210');
  assert.equal(displayPhone('9876543210'), '+91 98765 43210');
});

test('UAE numbers: +971 / 971 / 00971 all kept as +971, never given 91', () => {
  for (const v of ['+971 50 123 4567', '+971501234567', '00971 50 123 4567', '971501234567', '971 50 123 4567', '+971 050 123 4567']) {
    assert.equal(toE164(v), '+971501234567', v);
  }
  const n = normalizePhone('971501234567')!;
  assert.equal(n.waDigits, '971501234567');
  assert.equal(n.country, '971');
  assert.equal(n.display, '+971 50 123 4567');
  const link = buildWhatsAppLink('+971 50 123 4567', 'வணக்கம் 🙏')!;
  assert.ok(link.startsWith('https://api.whatsapp.com/send?phone=971501234567&text='));
  assert.ok(!link.includes('phone=91971'));
  assert.equal(buildSmsLink('971501234567'), 'sms:+971501234567');
  // UAE landline (8 digits after the code).
  assert.equal(toE164('97125551234'), '+97125551234');
});

test('Other Gulf codes without "+" when the length fits', () => {
  assert.equal(toE164('966512345678'), '+966512345678');
  assert.equal(toE164('97433123456'), '+97433123456');
  assert.equal(toE164('96891234567'), '+96891234567');
  assert.equal(toE164('96551234567'), '+96551234567');
  assert.equal(toE164('97336123456'), '+97336123456');
  assert.equal(toE164('+44 20 7946 0958'), '+442079460958');
});

test('Unparseable numbers are never guessed', () => {
  for (const v of ['12345', '1234567890', '0501234567', '97150', '+971 12', 'abc']) assert.equal(normalizePhone(v), null, v);
});

test('Country selector: 10 digits for India, 7–15 after other codes', () => {
  assert.equal(phoneFromParts('91', '98765 43210')?.e164, '+919876543210');
  assert.equal(phoneFromParts('91', '98765'), null);
  assert.equal(phoneFromParts('971', '50 123 4567')?.e164, '+971501234567');
  assert.equal(phoneFromParts('971', '050 123 4567')?.e164, '+971501234567');
  assert.equal(phoneFromParts('971', '971501234567')?.e164, '+971501234567');
  assert.equal(phoneFromParts('971', '123456'), null);
  assert.equal(phoneFromParts('971', '1234567')?.e164, '+9711234567');
  assert.equal(phoneFromParts('966', '1234567890123456'), null);
  // What the selector stores parses back to the same number.
  for (const [c, l] of [['91', '9876543210'], ['971', '501234567'], ['974', '33123456']]) {
    const e = phoneFromParts(c, l)!.e164;
    assert.equal(toE164(e), e);
  }
});

test('Migration 00032 mirrors the JS rules and logs unparsed numbers', () => {
  const sql = readFileSync('supabase/migrations/20261208120000_00032_international_phone_numbers.sql', 'utf8');
  assert.match(sql, /CREATE OR REPLACE FUNCTION normalize_phone/);
  assert.match(sql, /'971', '966', '974', '968', '965', '973'/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS phone_unparsed_numbers/);
  assert.match(sql, /ON CONFLICT DO NOTHING/);
});

test('Picker codes +1, +44, +65, +60: E.164 stored, digits-only links, bare digits still Indian', () => {
  assert.equal(phoneFromParts('1', '202 555 0123')?.e164, '+12025550123');
  assert.equal(phoneFromParts('44', '07911 123456')?.e164, '+447911123456');
  assert.equal(phoneFromParts('65', '9123 4567')?.e164, '+6591234567');
  assert.equal(phoneFromParts('60', '12 345 6789')?.e164, '+60123456789');
  assert.equal(buildWhatsAppLink('+65 9123 4567'), 'https://api.whatsapp.com/send?phone=6591234567');
  // Without "+", a 10-digit number starting 6–9 stays Indian (never read as +65 / +60).
  assert.equal(toE164('6591234567'), '+916591234567');
});

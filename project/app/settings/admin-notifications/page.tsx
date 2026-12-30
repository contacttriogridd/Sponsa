'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, MessageCircle, Plus, RotateCcw, Save, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { PhoneInput, phoneForSave } from '@/components/shared/PhoneInput';
import { PhoneLink } from '@/components/shared/PhoneLink';
import { supabase } from '@/lib/supabase/client';
import { useAuth } from '@/lib/auth-context';
import { messagingSettingsFrom, type SendMode } from '@/lib/messaging';
import { sendViaApi } from '@/lib/message-service';
import { clearAdminAlertContext } from '@/lib/admin-alert-client';
import {
  ADMIN_ALERT_PLACEHOLDERS, ADMIN_ALERT_TYPES, DEFAULT_ADMIN_ALERT_TEMPLATE, SAMPLE_ALERT_VALUES, adminAlertSettingsFrom, fillAdminAlert,
  type AdminAlertKind, type AdminRecipient,
} from '@/lib/admin-alert';
import { buildWhatsAppUrl } from '@/lib/whatsapp';
import { whatsappNumber } from '@/lib/phone';

/** Settings → Admin Notifications: who gets "Message Sent" alerts, for which messages, and the layout. Admin only. */
export default function AdminNotificationsPage() {
  const { appUser } = useAuth();
  const isAdmin = appUser?.role === 'admin';
  const [orgId, setOrgId] = useState<string | null>(null);
  const [recipients, setRecipients] = useState<AdminRecipient[]>([]);
  const [types, setTypes] = useState<Partial<Record<AdminAlertKind, boolean>>>({});
  const [template, setTemplate] = useState(DEFAULT_ADMIN_ALERT_TEMPLATE);
  const [sendMode, setSendMode] = useState<SendMode>('manual');
  const [testNumber, setTestNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    supabase.from('organization_settings').select('*').limit(1).maybeSingle().then(({ data }) => {
      const messaging = messagingSettingsFrom(data);
      const s = adminAlertSettingsFrom(data, { name: messaging.adminName, phone: messaging.adminNumber });
      setOrgId((data?.id as string) || null);
      setRecipients(s.recipients);
      setTypes(s.types);
      setTemplate(s.template);
      setSendMode(messaging.sendMode);
      setTestNumber(s.recipients[0]?.phone || '');
      setLoaded(true);
    });
  }, []);

  const preview = useMemo(() => fillAdminAlert(template, SAMPLE_ALERT_VALUES), [template]);
  const unknown = useMemo(() => Array.from(template.matchAll(/\{\{\s*(\w+)\s*\}\}/g)).map((m) => m[1])
    .filter((k) => !(ADMIN_ALERT_PLACEHOLDERS as readonly string[]).includes(k)), [template]);

  async function save() {
    const cleaned: AdminRecipient[] = [];
    for (const [i, r] of recipients.entries()) {
      if (!r.phone.trim() && !r.name.trim()) continue;
      const phone = phoneForSave(r.phone);
      if (!phone.value) { toast.error(`Admin ${i + 1}: ${phone.error || 'enter a phone number'}.`); return; }
      cleaned.push({ name: r.name.trim() || 'Admin', phone: phone.value, active: r.active });
    }
    if (!cleaned.some((r) => r.active)) { toast.error('Keep at least one admin turned on.'); return; }
    if (unknown.length) { toast.error(`Unknown placeholder: ${unknown.map((k) => `{{${k}}}`).join(', ')}.`); return; }
    if (!orgId) { toast.error('Save the main Settings page once first.'); return; }
    setBusy(true);
    const { error } = await supabase.from('organization_settings').update({
      admin_alert_recipients: cleaned,
      admin_alert_types: types,
      // The built-in layout is stored as "default" (NULL), so later improvements reach it.
      admin_alert_template: template.trim() === DEFAULT_ADMIN_ALERT_TEMPLATE ? null : template,
    }).eq('id', orgId);
    setBusy(false);
    if (error) {
      toast.error(/admin_alert/.test(error.message) && error.code !== '42501' ? 'This needs database migration 00043.' : error.message);
      return;
    }
    setRecipients(cleaned);
    clearAdminAlertContext();
    toast.success('Admin notifications saved');
  }

  async function sendTestAutomatic() {
    const wa = whatsappNumber(testNumber);
    if (!wa) { toast.error('Enter a valid test number.'); return; }
    setBusy(true);
    const r = await sendViaApi(wa, preview);
    setBusy(false);
    if (r.success) toast.success('Test message sent');
    else toast.error(r.configured ? `Test failed: ${r.error || 'unknown error'}` : 'The WhatsApp API is not configured. Switch to Manual mode or set it up first.');
  }

  const setRecipient = (i: number, patch: Partial<AdminRecipient>) => setRecipients((list) => list.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <AppLayout>
      <div className="max-w-3xl space-y-5">
        <div>
          <Link href="/settings" className="text-sm text-muted-foreground inline-flex items-center gap-1 hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" />Settings</Link>
          <h1 className="text-2xl font-semibold mt-1">Admin Notifications · நிர்வாகி அறிவிப்புகள்</h1>
          <p className="text-sm text-muted-foreground mt-1">
            After a message to a sponsor is sent, the admin gets one “Message Sent” alert with the exact message.
            {sendMode === 'automatic' ? ' Automatic mode: sent by the server.' : ' WhatsApp-link mode: after you confirm the sponsor message was sent, tap “Notify admin”.'}
          </p>
          {!isAdmin && loaded && <p className="text-sm text-warning mt-2">Only an admin can change these settings.</p>}
        </div>

        <Card className="p-4 space-y-3">
          <h3 className="font-semibold">Admins · நிர்வாகிகள்</h3>
          {recipients.map((r, i) => (
            <div key={i} className="grid sm:grid-cols-[1fr_1.3fr_auto_auto] gap-2 items-end">
              <div className="space-y-1"><Label className="text-xs">Name</Label><Input value={r.name} onChange={(e) => setRecipient(i, { name: e.target.value })} disabled={!isAdmin} /></div>
              <div className="space-y-1"><Label className="text-xs">WhatsApp number</Label><PhoneInput value={r.phone} onChange={(v) => setRecipient(i, { phone: v })} disabled={!isAdmin} /></div>
              <label className="flex items-center gap-2 h-10 text-sm"><Switch checked={r.active} onCheckedChange={(v) => setRecipient(i, { active: v })} disabled={!isAdmin} />On</label>
              {isAdmin && <Button variant="ghost" size="icon" className="h-10 w-10" aria-label={`Remove ${r.name}`} onClick={() => setRecipients((list) => list.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>}
            </div>
          ))}
          {isAdmin && <Button variant="outline" className="h-10" onClick={() => setRecipients((list) => [...list, { name: '', phone: '', active: true }])}><Plus className="h-4 w-4 mr-1.5" />Add admin</Button>}
          <p className="text-xs text-muted-foreground">The daily summary still goes to the Admin WhatsApp Number on the main Settings page.</p>
        </Card>

        <Card className="p-4 space-y-3">
          <h3 className="font-semibold">Send an alert for · எந்த செய்திகளுக்கு</h3>
          <div className="grid sm:grid-cols-2 gap-2">
            {ADMIN_ALERT_TYPES.map((t) => (
              <label key={t.kind} className="flex items-start gap-3 rounded-lg border border-border p-2.5 cursor-pointer">
                <Switch checked={types[t.kind] !== false} onCheckedChange={(v) => setTypes((x) => ({ ...x, [t.kind]: v }))} disabled={!isAdmin} className="mt-0.5" />
                <span className="min-w-0"><span className="block text-sm font-medium">{t.label}</span><span className="block text-xs text-muted-foreground break-words">{t.example}</span></span>
              </label>
            ))}
          </div>
        </Card>

        <div className="grid lg:grid-cols-2 gap-5">
          <Card className="p-4 space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold">Template</h3>
              {isAdmin && <Button size="sm" variant="ghost" onClick={() => setTemplate(DEFAULT_ADMIN_ALERT_TEMPLATE)}><RotateCcw className="h-3.5 w-3.5 mr-1" />Reset to default</Button>}
            </div>
            <Textarea value={template} onChange={(e) => setTemplate(e.target.value)} rows={9} className="text-sm font-mono" readOnly={!isAdmin} />
            <p className="text-xs text-muted-foreground">
              {ADMIN_ALERT_PLACEHOLDERS.map((k) => `{{${k}}}`).join(' ')}. A line whose values are all empty is left out.
            </p>
            {unknown.length > 0 && <p className="text-xs text-destructive">Unknown: {unknown.map((k) => `{{${k}}}`).join(', ')}</p>}
          </Card>
          <Card className="p-4 space-y-2 min-w-0">
            <h3 className="font-semibold">Preview · முன்னோட்டம்</h3>
            <p className="text-sm whitespace-pre-wrap break-words rounded-md bg-muted p-3">{preview}</p>
          </Card>
        </div>

        <Card className="p-4 space-y-3">
          <h3 className="font-semibold">Send test message</h3>
          <p className="text-sm text-muted-foreground">Sends the preview above to a test number. No sponsor gets anything.</p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1 flex-1 min-w-[220px]"><Label className="text-xs">Test number</Label><PhoneInput value={testNumber} onChange={setTestNumber} /></div>
            {sendMode === 'automatic' ? (
              <Button className="h-10" disabled={busy} onClick={sendTestAutomatic}><Send className="h-4 w-4 mr-1.5" />Send test message</Button>
            ) : (
              <PhoneLink href={buildWhatsAppUrl(testNumber, preview)} newTab>
                <Button className="h-10 bg-green-600 hover:bg-green-700 text-white"><MessageCircle className="h-4 w-4 mr-1.5" />Send test message</Button>
              </PhoneLink>
            )}
          </div>
        </Card>

        {isAdmin && (
          <div className="flex justify-end">
            <Button className="h-11" disabled={busy || !loaded} onClick={save}><Save className="h-4 w-4 mr-1.5" />Save</Button>
          </div>
        )}
      </div>
    </AppLayout>
  );
}

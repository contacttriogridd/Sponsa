'use client';

import { useEffect, useState } from 'react';
import { BellRing, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { PhoneLink } from '@/components/shared/PhoneLink';
import { useAuth } from '@/lib/auth-context';
import { getPendingMessages, resolvePending, subscribePending, type PendingMessage } from '@/lib/message-service';
import {
  getAlertQueue, markAlertOpened, resendAdminAlert, skipQueuedAlert, subscribeAdminAlerts, subscribeAlertQueue, type QueuedAlert,
} from '@/lib/admin-alert-client';
import { normalizePhone } from '@/lib/phone';
import { buildWhatsAppUrl } from '@/lib/whatsapp';

const SHOW_AFTER_MS = 1500;

/**
 * "Did you send the message?" A wa.me link only opens WhatsApp, so the app asks
 * when the employee comes back. Yes marks the log sent; No removes the entry.
 * Then, for WhatsApp-link mode, "Notify admin" opens WhatsApp with the admin
 * alert filled in. Automatic alerts that fail show "Resend to admin".
 */
export function MessageConfirmHost() {
  const { appUser } = useAuth();
  const [current, setCurrent] = useState<PendingMessage | null>(null);
  const [alert, setAlert] = useState<QueuedAlert | null>(null);

  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      const next = getPendingMessages().find((p) => Date.now() - p.openedAt > SHOW_AFTER_MS) || null;
      setCurrent((prev) => (prev?.id === next?.id ? prev : next));
      const queued = getAlertQueue()[0] || null;
      setAlert((prev) => (prev && queued && prev.logId === queued.logId && prev.done.length === queued.done.length ? prev : queued));
    };
    check();
    const interval = setInterval(check, 1000);
    const unsubscribe = subscribePending(check);
    const unsubscribeQueue = subscribeAlertQueue(check);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(interval);
      unsubscribe();
      unsubscribeQueue();
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  // Automatic mode: the sponsor message stays sent; the admin alert can be sent again.
  useEffect(() => subscribeAdminAlerts((e) => {
    if (e.status !== 'failed') return;
    toast.error(`Admin alert not sent${e.error ? `: ${e.error}` : ''}. The sponsor's message is still marked sent.`, {
      duration: 15000,
      action: { label: 'Resend to admin', onClick: () => { resendAdminAlert(e.logId); } },
    });
  }), []);

  const box = 'fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-[200] w-[calc(100%-2rem)] max-w-md pointer-events-auto rounded-xl border border-border bg-card shadow-xl p-4';

  // pointer-events-auto: stays clickable while a dialog is open behind it.
  if (current) {
    return (
      <div className={box}>
        <p className="text-sm font-medium">Did you send the message?</p>
        <p className="text-sm text-muted-foreground mt-0.5">{current.label}</p>
        <div className="flex gap-2 mt-3">
          <Button size="sm" onClick={() => { setCurrent(null); resolvePending(current.id, true); }}>Yes, sent</Button>
          <Button size="sm" variant="outline" onClick={() => { setCurrent(null); resolvePending(current.id, false); }}>No</Button>
        </div>
      </div>
    );
  }

  if (!alert) return null;
  const by = { id: appUser?.id, name: appUser?.full_name || appUser?.email };
  const left = alert.recipients.filter((r) => !alert.done.includes(normalizePhone(r.phone)?.waDigits || r.phone));
  return (
    <div className={box}>
      <p className="text-sm font-medium flex items-center gap-1.5"><BellRing className="h-4 w-4 text-primary" />Notify admin · நிர்வாகிக்கு தெரிவிக்கவும்</p>
      <p className="text-sm text-muted-foreground mt-0.5">{alert.label}</p>
      <div className="flex flex-wrap gap-2 mt-3">
        {left.map((r) => (
          <PhoneLink key={r.phone} href={buildWhatsAppUrl(r.phone, alert.text)} newTab editHref="/settings/admin-notifications"
            onClick={() => { setAlert({ ...alert, done: [...alert.done, normalizePhone(r.phone)?.waDigits || r.phone] }); markAlertOpened(alert, r, by); }}>
            <Button size="sm" className="bg-green-600 hover:bg-green-700 text-white">
              <MessageCircle className="h-4 w-4 mr-1.5" />Notify {alert.recipients.length > 1 ? r.name : 'admin'}
            </Button>
          </PhoneLink>
        ))}
        <Button size="sm" variant="ghost" onClick={() => { setAlert(null); skipQueuedAlert(alert.logId); }}>Skip</Button>
      </div>
    </div>
  );
}

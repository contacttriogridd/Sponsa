-- ============================================================
-- 00043 (31 Dec 2026): Admin alert for every message sent to a sponsor.
--
-- Replaces the old "Also send sponsor details to Admin" text (same feature, new
-- layout); no second alert is added. Additive only: nothing is dropped or reset.
--
--   organization_settings
--     admin_alert_recipients  [{name, phone, active}] — one or more admins; filled
--                             once from the current Admin WhatsApp Number
--     admin_alert_template    the alert layout; NULL = the built-in default
--     admin_alert_types       {"donation_thanks": true, "festival": false, …};
--                             a type that is not listed is on
--   message_logs (sponsor messages)
--     alert_kind, alert_type_name, alert_type_details   the alert's Type line
--     admin_alert_status      pending → sending → sent | failed | skipped | off
--     admin_alert_error, admin_alert_at
--   message_logs (admin alerts)
--     admin_alert_for         the sponsor message the alert is about; one sent
--                             alert per sponsor message per admin number
--
-- Sponsor messages logged before this migration keep admin_alert_status NULL and
-- never get an alert. The messages sponsors receive are not changed.
-- ============================================================

ALTER TABLE organization_settings ADD COLUMN IF NOT EXISTS admin_alert_recipients jsonb;
ALTER TABLE organization_settings ADD COLUMN IF NOT EXISTS admin_alert_template text;
ALTER TABLE organization_settings ADD COLUMN IF NOT EXISTS admin_alert_types jsonb;

-- The current admin stays the default recipient (only when nothing is set yet).
UPDATE organization_settings
SET admin_alert_recipients = jsonb_build_array(jsonb_build_object(
  'name', coalesce(nullif(btrim(admin_name), ''), 'UDHAYA KUMAR'),
  'phone', coalesce(nullif(btrim(admin_whatsapp_number), ''), '919629522777'),
  'active', true))
WHERE admin_alert_recipients IS NULL;

-- Only an admin may change the alert settings (other settings keep their rules).
CREATE OR REPLACE FUNCTION guard_admin_alert_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (NEW.admin_alert_recipients IS DISTINCT FROM OLD.admin_alert_recipients
      OR NEW.admin_alert_template IS DISTINCT FROM OLD.admin_alert_template
      OR NEW.admin_alert_types IS DISTINCT FROM OLD.admin_alert_types)
     AND auth.uid() IS NOT NULL AND coalesce(current_app_role(), '') <> 'admin' THEN
    RAISE EXCEPTION 'Only an admin can change Admin Notifications.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS organization_settings_admin_alert_guard ON organization_settings;
CREATE TRIGGER organization_settings_admin_alert_guard BEFORE UPDATE ON organization_settings
  FOR EACH ROW EXECUTE FUNCTION guard_admin_alert_settings();

ALTER TABLE message_logs ADD COLUMN IF NOT EXISTS alert_kind text;
ALTER TABLE message_logs ADD COLUMN IF NOT EXISTS alert_type_name text;
ALTER TABLE message_logs ADD COLUMN IF NOT EXISTS alert_type_details text;
ALTER TABLE message_logs ADD COLUMN IF NOT EXISTS admin_alert_status text;
ALTER TABLE message_logs ADD COLUMN IF NOT EXISTS admin_alert_error text;
ALTER TABLE message_logs ADD COLUMN IF NOT EXISTS admin_alert_at timestamptz;
ALTER TABLE message_logs ADD COLUMN IF NOT EXISTS admin_alert_for uuid REFERENCES message_logs(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'message_logs_admin_alert_status_check') THEN
    ALTER TABLE message_logs ADD CONSTRAINT message_logs_admin_alert_status_check
      CHECK (admin_alert_status IS NULL OR admin_alert_status IN ('pending', 'sending', 'sent', 'failed', 'skipped', 'off'));
  END IF;
END $$;

-- One sent alert per sponsor message per admin number: a retry, refresh or double click can't add another.
CREATE UNIQUE INDEX IF NOT EXISTS idx_message_logs_one_admin_alert
  ON message_logs (admin_alert_for, recipient_phone)
  WHERE admin_alert_for IS NOT NULL AND status IN ('sent', 'delivered');
CREATE INDEX IF NOT EXISTS idx_message_logs_admin_alert_status ON message_logs (admin_alert_status)
  WHERE admin_alert_status IN ('pending', 'failed');

NOTIFY pgrst, 'reload schema';

-- Check: the admin recipients now set.
SELECT admin_alert_recipients, admin_alert_template IS NULL AS default_template FROM organization_settings;

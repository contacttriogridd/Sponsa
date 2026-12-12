# VP Trust Sponsa: full update plan (December 2026)

## Current schema (migrations 00001–00034)

| Brief entity | Today | Gap |
|---|---|---|
| Sponsor | `sponsors` (regular) and `monthly_sponsors` (separate table, optional `sponsor_id` link). Phone E.164 (00029/00032). `monthly_sponsors.deleted_at` soft delete. | No sponsor type Normal/Monthly/Both on one record; no alternate phone on monthly; no soft delete on `sponsors`. |
| Family member | `family_members` (regular), `monthly_family_members` (monthly) | Two tables; relation lists differ. |
| Occasion | `special_occasions` (+ `occasion_types` master, 00017; yearly/lunar dates) | Reminder on/off + lead days per occasion type. |
| Sponsorship plan | Spread over `monthly_sponsors.payment_day`, `.reminder_recurrence` (00034), `.sponsor_events` jsonb (00026) | No plan table; one sponsor can't have several dated plans with amount/start/end. |
| Donation | `donations` (single source, 00027) + `in_name_of`, `reason`, `reason_detail` (00033) | No beneficiary link (family member id), relation, received status/date, reference no. separate from transaction id. |
| Reminder | `monthly_due_reminders` (00034, monthly only), `sponsorship_reminders` (D-3/2/1), `reminders`, `monthly_sponsor_reminders` (star-day dedup) | Occasion reminders not in the same panel; no Skipped status; no Overdue group. |
| Masters | `occasion_types`, `monthly_observances` (lunar dates 2026–2036, move/hide/note, CSV import), `message_templates`, `organization_settings` | Special day types fixed in code (7 keys); country codes in code; one ack recipient. |
| Roles | `app_users.role`: admin / collector / viewer | Brief wants Admin + Staff. |
| Activity log | `audit_logs` table exists (00001), not written by the app | Needs triggers. |

## Already shipped (8–9 Dec, commits 2af9019…fe5892d)
B1 (most), B2 (registration order + Name A–Z + date in row), B3 (in_name_of + reason, ack variables), B4 (monthly reminders panel, Send / Send all due, cron + on load), B5 (Amavasai/Pournami dates on dashboard with names inside the lead-day window).

## Remaining work, by phase
- **Phase 1 — B1–B5 gaps**: more country codes (+1, +44, +65, +60) from a Settings list; Next-due sort + phone search; donation form with family member pick / add inline, relation, received status, reference; reminder → donation prefill; reminders panel for occasions too, with Overdue, Mark sent, Skip, Record donation; day cards with up to 5 names + "+N more", status per name, the same on Calendar; moved lunar date moves its reminders.
- **Phase 2 — Part C**: special day types master, country codes master, per-type lead days, multiple ack recipients, sending-mode switch, reports (by month / type / sponsor, unpaid monthly), JSON/CSV backup export, activity log triggers, soft delete + restore, global search, Admin/Staff roles.

## Phase 1 status (11 Dec 2026)

- B1–B5 done and committed. Migrations to run, in order: **00035**, **00036**. Each prints before/after record counts.
- **B5 root cause:** the Amavasai / Pournami card listed only monthly sponsors *linked* to the day (Monthly Event list or
  reminder setting), and dates beyond the "days before" window showed only a count ("2 sponsors"). So Amavasai 7 Jan
  (no linked sponsors) showed nobody, and Pournami 23 Dec showed a number with no names.
  Fix: every active monthly sponsor is on every Amavasai and Pournami (`lib/day-sponsors.ts → sponsorsForDay`), every
  card shows names (5, then "+N more"), and each name has Pending / Sent / Received status. Regression test:
  `tests/day-sponsors.test.ts`.
- Phase 2 (Part C: Settings masters, reports, activity log, restore, global search, roles) follows after Phase 1 is live.

## Phase 2 status (11 Dec 2026)

- Migration to run: **00037** (prints before/after counts).
- Settings: lead days per type, extra acknowledgment recipients, country-code list, Special day types master
  (rename / icon / on-off / add), 1 November warning, template variable picker with sample preview.
- Reports: by month / type / sponsor for a period, unpaid monthly sponsors for a month; Excel (all sheets) and CSV.
- Activity log (database triggers → audit_logs), Recycle bin (deleted rows kept with what was deleted with them;
  admin restore), global search, Admin / Staff / View only.
- Not done: a configurable reminder time (the 6:00 AM IST schedule lives in vercel.json; changing it is a code change).

## Family-member donations (12 Dec 2026)

- Migration to run: **00038** (prints before/after counts and `donations_unchanged`, which must be `true`).
- Masters: `relations` (25 rows: the 23 listed + Spouse / Grandchild already in use) and `donation_reasons` (18),
  edited in Settings → Relations / Donation Reasons. Off = hidden for new entries; old records keep their label.
- Donations: `beneficiary_type`, `family_member_ids`, `other_beneficiary_name`, `reason_id`. The reason note stays in
  `reason_detail`, the linked occasion in `occasion_id`, the linked reminder in `reminder_id`. `in_name_of` /
  `beneficiary_relation` are still written so every list, search and message keeps working.
- Record Donation: family head (left) and "Family Members of <Head>" (right; collapsible on phones), Self / members
  (multi-select) / Whole family / Other name, + Add family member, reason picker with chips, smart label
  ("Daughter's Birthday · மகள் பிறந்தநாள்"), Suggested from a saved occasion within ± N days (Settings).
- Member cards (sponsor Family tab, monthly sponsor drawer): Donations (n) and Record donation.
- Reminders: occasions have Remind on/off and Send to member; per-occasion lead days; monthly family members'
  birthdays get yearly reminders; a donation for the member's occasion marks that year's reminder Received.
- Reports: By reason / family head / member / relation, filters (head, member, relation, reason), Excel + CSV.
- Templates: `{{family_head_name}}`, `{{member_name}}`, `{{reason_label}}`, `{{reason_message}}`; default EN/TA
  thank-you notes updated (saved custom templates are not changed).

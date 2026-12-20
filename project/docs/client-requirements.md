# Client requirements register

Every client change request gets a permanent ID and a row here. New requests
are **appended** to this file (new section, new IDs); they are never written
from memory. Each row names the files changed and the test that covers it.

Tests run with `npm test` (the `test` script in `package.json`).

## 16–17 Dec 2026 — VP Trust (Preethi), review of the live app (C1–C10 on 16 Dec, C11 on 17 Dec)

Test file: `tests/dec16-client-changes.test.ts`. Every test name starts with its ID.

| ID | Requirement | Files changed | Test | Status |
|----|-------------|---------------|------|--------|
| C1 | Record Donation loads the sponsor's saved family automatically (family members, relatives saved on occasions, linked monthly sponsors and their family). If there are none, one can be added inline and is saved to the sponsor. | `components/shared/FamilyMembersPanel.tsx`, `lib/family-people.ts` | `C1 family members: …` | Done |
| C2 | Sponsors page and dashboard show each category (Birthday, Child Birthday, Wedding Anniversary, Death Anniversary, Other Events) with its count and every person's name; Total Sponsors breaks down by category and person. | `lib/sponsor-categories.ts`, `components/shared/SponsorCategoryBreakdown.tsx`, `app/sponsors/page.tsx`, `app/dashboard/page.tsx` | `C2 sponsor count: …` | Done |
| C3 | Dashboard: read-only list (no buttons) of every monthly sponsor not paid for the current month: full name, phone, monthly amount, due date. Monthly sponsors only. Uses the C8 calculation. | `lib/monthly-dues.ts`, `lib/monthly-dues-store.ts`, `components/dashboard/UnpaidMonthlyPanel.tsx`, `app/dashboard/page.tsx` | `C3 unpaid monthly sponsors: …` | Done |
| C4 | Dashboard has no Overdue section and no "Send all due" button: the Reminders Due panel is removed from the dashboard (C11). Occasion and special-day reminders stay on their own pages. | `app/dashboard/page.tsx`, `lib/dashboard-sections.ts` | `C4 dashboard: …` | Done |
| C5 | Dashboard: Recent donations card removed (hidden by config; data kept). | `lib/dashboard-sections.ts`, `app/dashboard/page.tsx` | `C5 C6 F2 dashboard sections …` | Done |
| C6 | Dashboard: Follow-ups card removed (hidden by config; data kept). Interpretation: the client's item 4 is this card. | `lib/dashboard-sections.ts`, `app/dashboard/page.tsx` | `C5 C6 F2 dashboard sections …` | Done — interpretation to confirm |
| C7 | Star days this week and the Amavasai & Pournami card list the full name of every monthly sponsor for the day; no "+N more". | `components/shared/DaySponsorNames.tsx`, `components/monthly/UpcomingObservancesCard.tsx`, `components/monthly/StarDaysThisWeekCard.tsx` | `C7 Amavasai / Pournami and star days …` | Done |
| C8 | Monthly Sponsors page table, one row per active monthly sponsor: name, monthly amount, this-month status (paid / partly paid / unpaid / not set), received this year, balance due (this month's amount minus what was received for it). | `lib/monthly-dues.ts`, `components/monthly/MonthlySponsorTable.tsx`, `app/monthly-sponsors/page.tsx` | `C8 per-sponsor table: …` | Done |
| C9 | Monthly Sponsors page shows each monthly sponsor not fully paid for the month shown, with Send (the month's request message) and Record donation. Same list and calculation as C11. The client's item 7 is this page. | `components/monthly/MonthlyDuesList.tsx`, `lib/monthly-dues.ts`, `app/monthly-sponsors/page.tsx` | `C9 monthly dues on the Monthly Sponsors page: …` | Done |
| C11 | Donations page: a separate Dues column beside the donations list (stacked below on phones): sponsor name, phone, monthly amount, due month, status (unpaid / partly paid / not set), Send and Record donation. Reuses the C8/C9 calculation and list. The dashboard keeps only the read-only C3 list (interpretation to confirm). Due month = the current month. | `app/donations/page.tsx`, `components/monthly/MonthlyDuesList.tsx`, `lib/monthly-dues.ts`, `app/dashboard/page.tsx`, `lib/dashboard-sections.ts` | `C11 Donations → Dues: …` | Done — interpretation to confirm |
| C10 | Monthly Collection = sum of active sponsors' amounts; Pending = expected − collected (not below 0). Amount = the monthly amount, else the sponsor's event-plan amounts for the events in that month (client choice, 16 Dec 2026). Sponsors with neither show "Amount not set" and are counted separately, never ₹0. | `lib/monthly-dues.ts`, `lib/monthly-dues-store.ts`, `app/monthly-sponsors/page.tsx` | `C10 Monthly Collection: …` | Done |
| F1 | No hardcoded names, festivals, dates or months; due lists and observance lists come from sponsor and calendar data. | all new `lib/` and component files above | `F1 no hardcoded months, dates or events: …` | Done |
| F2 | Dashboard sections are driven by one config list; Recent donations and Follow-ups hidden by default. Overdue is gone from the dashboard altogether (C4/C11), not just hidden. | `lib/dashboard-sections.ts`, `app/dashboard/page.tsx` | `C5 C6 F2 dashboard sections …` | Done |
| F3 | This register: every ID with description, files, test and status; future requests appended here. | `docs/client-requirements.md` | — (document) | Done |
| F4 | One test file covering C2, C3, C4, C7, C8, C10, C11 and F1 (plus C1, C5, C6, C9, F2), listed in the `test` script. | `tests/dec16-client-changes.test.ts`, `package.json` | all of the above | Done |

### How to show or hide a dashboard section

Edit `visible` for the section in `lib/dashboard-sections.ts`. Hiding a section
only stops it being drawn; no sponsor, donation or reminder data is deleted.

## 20 Dec 2026 — VP Trust, client round 3 (C12–C24)

Status rule: "Done" only when the test passes **and** the route has been checked
logged in at 375 / 768 / 1024 / 1440 / 1920 px. Locally the routes return 200
and fit every width, but without a Supabase login they show the login page,
so the logged-in check is still to do on the live app.

Needs migration **00039** (`supabase/migrations/20261220120000_00039_occasion_date_optional.sql`) before deploying.

| ID | Requirement | Files changed | Test | Status |
|----|-------------|---------------|------|--------|
| C12 | Dashboard: "Not paid this month" panel removed; it is now Donations → Sponsors who have not given. | `lib/dashboard-sections.ts`, `app/dashboard/page.tsx` | `C12 dashboard: …` | Test passes · live route check pending |
| C13 | Donations: "Sponsors who have not given" for a chosen month (default this month): no donation in the month and (monthly plan unpaid or an occasion in the month). Name, phone, expected amount, due date, Send, Record donation. Own column on desktop, stacked on phones. Dues keeps the partly-paid sponsors (interpretation). | `lib/not-given.ts`, `components/donations/NotGivenList.tsx`, `app/donations/page.tsx` | `C13 sponsors who have not given: …` | Test passes · live route check pending — interpretation to confirm |
| C14 | Dashboard: the Past section is removed; the card shows upcoming dates only. | `components/dashboard/UpcomingPastCards.tsx`, `lib/dashboard-sections.ts` | `C14 dashboard: …` | Test passes · live route check pending |
| C15 | Star days: every monthly sponsor opted in to give on a star day this month. Standing "Give on star day" tick on the form; per-month changes from the card's picker (stored per sponsor, per observance, per month). | `lib/opt-ins.ts`, `lib/opt-ins-store.ts`, `components/monthly/OptInPicker.tsx`, `components/monthly/StarDaysThisWeekCard.tsx`, `components/monthly/MonthlySponsorForm.tsx` | `C15 star days: …` | Test passes · live route check pending |
| C16 | Amavasai & Pournami: only opted-in sponsors, full names; count = names. Form ticks (Monthly reminder / Monthly Events) are the standing choice; the card changes one month. Existing sponsors are not opted in automatically. | `lib/day-sponsors.ts`, `lib/monthly-reminders.ts`, `components/monthly/UpcomingObservancesCard.tsx`, `app/calendar/page.tsx`, `app/monthly-sponsors/star-calendar/page.tsx` | `C16 Amavasai / Pournami: …` | Test passes · live route check pending |
| C17 | Add an occasion: no required occasion fields (date, type, relationship, names, contact); partial data allowed. | `lib/occasion-draft.ts`, `components/shared/OccasionFields.tsx` | `C17 C18 add an occasion: …` | Test passes · live route check pending |
| C18 | The sponsor contact details stay required; only a typed contact phone must be a valid number. | `lib/occasion-draft.ts`, `components/shared/SponsorForm.tsx` (unchanged rules) | `C17 C18 add an occasion: …` | Test passes · live route check pending |
| C19 | An occasion without a date: saved with the date empty and reminders off, shown as "Date not set". Migration 00039 lets the date be empty (client choice, 20 Dec 2026). | `supabase/migrations/20261220120000_00039_occasion_date_optional.sql`, `lib/types.ts`, `lib/occasion-draft.ts`, `lib/occasion-text.ts`, `lib/date-utils.ts`, `lib/recurrence.ts`, `lib/today-reminders.ts`, `components/shared/OccasionForm.tsx`, `components/shared/SponsorshipForm.tsx` | `C19 an occasion without a date: …` | Test passes · live route check pending — run 00039 first |
| C20 | XLSX monthly report: Sponsor name, Donor, For, Event, Event date, Donation date, Amount; totals and distinct donors. The Donations list shares the report's month and filter and loads every row (it stopped at 1000 rows before). | `lib/export.ts`, `lib/export-xlsx.ts`, `lib/select-all.ts`, `components/shared/MonthlyReportDownload.tsx`, `app/donations/page.tsx` | `C20 monthly report: …`, `C20 selectAll …` | Test passes · live route check pending |
| C21 | Sponsor count check (admin, Reports): sponsor records, monthly only, linked pairs, distinct people, family members, distinct donors, possible duplicates and missing links. Read-only; numbers to be sent back by the client. | `lib/reconcile.ts`, `components/reports/ReconciliationCard.tsx`, `app/reports/page.tsx` | `C21 reconciliation: …` | Test passes · live route check pending — numbers awaited |
| C22 | Sponsors given = distinct donors; every donation is counted; a donor giving for family members is one donor (a linked monthly record is the same donor). | `lib/donors.ts`, `app/donations/page.tsx`, `app/reports/page.tsx`, `app/sponsors/page.tsx` | `C22 sponsors given …` | Test passes · live route check pending |
| C23 | Recording a donation: self → his own name; for family → his name as donor and the member as "For". Uses the existing columns (00033 / 00035 / 00038); no schema change. | `lib/donors.ts` (display/export) | `C23 recording a donation: …` | Test passes · live route check pending |
| C24 | Every listed screen fits 375–1920 px: dialogs have a max height and scroll inside; tables scroll in their own box. | `components/ui/dialog.tsx`, `components/ui/alert-dialog.tsx`, `components/monthly/MonthlySponsorDetailDrawer.tsx` | `C24 every screen fits …` | Test passes · live route check pending |
| F1 | No hardcoded names, festivals, dates or months in this round's code. | new `lib/` and component files above | `F1 no hardcoded names, …` | Done |
| F4 | One test file for C12–C24 and F1, in the `test` script. | `tests/dec20-client-changes.test.ts`, `package.json` | all of the above | Done |

<!-- Append the next client review below as a new "## <date> — <who>" section with new IDs. -->

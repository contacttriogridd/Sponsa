# Client requirements register

Every client change request gets a permanent ID and a row here. New requests
are **appended** to this file (new section, new IDs); they are never written
from memory. Each row names the files changed and the test that covers it.

Tests run with `npm test` (the `test` script in `package.json`).

## 16 Dec 2026 — VP Trust (Preethi), review of the live app

Test file: `tests/dec16-client-changes.test.ts`. Every test name starts with its ID.

| ID | Requirement | Files changed | Test | Status |
|----|-------------|---------------|------|--------|
| C1 | Record Donation loads the sponsor's saved family automatically (family members, relatives saved on occasions, linked monthly sponsors and their family). If there are none, one can be added inline and is saved to the sponsor. | `components/shared/FamilyMembersPanel.tsx`, `lib/family-people.ts` | `C1 family members: …` | Done |
| C2 | Sponsors page and dashboard show each category (Birthday, Child Birthday, Wedding Anniversary, Death Anniversary, Other Events) with its count and every person's name; Total Sponsors breaks down by category and person. | `lib/sponsor-categories.ts`, `components/shared/SponsorCategoryBreakdown.tsx`, `app/sponsors/page.tsx`, `app/dashboard/page.tsx` | `C2 sponsor count: …` | Done |
| C3 | Dashboard panel of every monthly sponsor not paid for the current month: full name, phone, monthly amount, due date. Monthly sponsors only. | `lib/monthly-dues.ts`, `lib/monthly-dues-store.ts`, `components/dashboard/UnpaidMonthlyPanel.tsx`, `app/dashboard/page.tsx` | `C3 unpaid monthly sponsors: …` | Done |
| C4 | Dashboard has no Overdue section and no "Send all due" button. Occasion and special-day reminders stay on their own pages. | `lib/dashboard-sections.ts`, `lib/reminders-due.ts`, `components/dashboard/DueRemindersPanel.tsx`, `app/dashboard/page.tsx` | `C4 dashboard: …` | Done |
| C5 | Dashboard: Recent donations card removed (hidden by config; data kept). | `lib/dashboard-sections.ts`, `app/dashboard/page.tsx` | `C5 C6 F2 dashboard sections …` | Done |
| C6 | Dashboard: Follow-ups card removed (hidden by config; data kept). Interpretation: the client's item 4 is this card. | `lib/dashboard-sections.ts`, `app/dashboard/page.tsx` | `C5 C6 F2 dashboard sections …` | Done — interpretation to confirm |
| C7 | Star days this week and the Amavasai & Pournami card list the full name of every monthly sponsor for the day; no "+N more". | `components/shared/DaySponsorNames.tsx`, `components/monthly/UpcomingObservancesCard.tsx`, `components/monthly/StarDaysThisWeekCard.tsx` | `C7 Amavasai / Pournami and star days …` | Done |
| C8 | Monthly Sponsors page table, one row per active monthly sponsor: name, monthly amount, this-month status (paid / unpaid / not set), received this year, balance due (this month's amount minus what was received for it). | `lib/monthly-dues.ts`, `components/monthly/MonthlySponsorTable.tsx`, `app/monthly-sponsors/page.tsx` | `C8 per-sponsor table: …` | Done |
| C9 | Monthly Sponsors page shows each monthly sponsor's dues (overdue, today, this week) with Send and Record donation. Interpretation: the client's item 7 is the monthly page. | `lib/reminders-due.ts`, `components/dashboard/DueRemindersPanel.tsx`, `app/monthly-sponsors/page.tsx` | `C9 monthly dues on the Monthly Sponsors page: …` | Done |
| C10 | Monthly Collection = sum of active sponsors' amounts; Pending = expected − collected (not below 0). Amount = the monthly amount, else the sponsor's event-plan amounts for the events in that month (client choice, 16 Dec 2026). Sponsors with neither show "Amount not set" and are counted separately, never ₹0. | `lib/monthly-dues.ts`, `lib/monthly-dues-store.ts`, `app/monthly-sponsors/page.tsx` | `C10 Monthly Collection: …` | Done |
| F1 | No hardcoded names, festivals, dates or months; due lists and observance lists come from sponsor and calendar data. | all new `lib/` and component files above | `F1 no hardcoded months, dates or events: …` | Done |
| F2 | Dashboard sections are driven by one config list; Recent donations, Follow-ups and Overdue hidden by default. | `lib/dashboard-sections.ts`, `app/dashboard/page.tsx` | `C5 C6 F2 dashboard sections …` | Done |
| F3 | This register: every ID with description, files, test and status; future requests appended here. | `docs/client-requirements.md` | — (document) | Done |
| F4 | One test file covering C2, C3, C4, C7, C8, C10 and F1 (plus C1, C5, C6, C9, F2), listed in the `test` script. | `tests/dec16-client-changes.test.ts`, `package.json` | all of the above | Done |

### How to show or hide a dashboard section

Edit `visible` for the section in `lib/dashboard-sections.ts`. Hiding a section
only stops it being drawn; no sponsor, donation or reminder data is deleted.
`due-overdue` and `due-send-all` are parts of the Reminders Due panel.

<!-- Append the next client review below as a new "## <date> — <who>" section with new IDs. -->

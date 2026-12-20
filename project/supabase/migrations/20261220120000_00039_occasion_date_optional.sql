-- ============================================================
-- 20 Dec 2026 (client round 3, C17 / C19): an occasion can be saved without
-- a date. Staff may add an occasion with partial details and fill in the
-- date later.
--
-- 1. special_occasions.occasion_date may be empty (NULL). Nothing else in the
--    table changes; person_name stays required and the app fills it with the
--    sponsor's name when no name is typed.
-- 2. An occasion without a date is saved with remind = false by the app and
--    shown as "Date not set". The reminder generator already skips it
--    (make_date(..., NULL) is NULL and only rows with a due date are used).
--
-- No rows are changed or deleted. Safe to run again. Ends with before/after
-- counts (they must be equal).
-- ============================================================

CREATE TEMP TABLE IF NOT EXISTS _counts_00039 AS
  SELECT (SELECT count(*) FROM special_occasions) AS occasions,
         (SELECT count(*) FROM special_occasions WHERE occasion_date IS NULL) AS without_date,
         (SELECT count(*) FROM due_reminders) AS due_reminders;

ALTER TABLE special_occasions ALTER COLUMN occasion_date DROP NOT NULL;

COMMENT ON COLUMN special_occasions.occasion_date IS
  'The occasion''s date. NULL when not set yet (migration 00039): the occasion is kept, reminders are off, and the app shows "Date not set".';

SELECT 'before' AS at, occasions, without_date, due_reminders FROM _counts_00039
UNION ALL
SELECT 'after', (SELECT count(*) FROM special_occasions),
       (SELECT count(*) FROM special_occasions WHERE occasion_date IS NULL),
       (SELECT count(*) FROM due_reminders);

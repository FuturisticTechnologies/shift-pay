/**
 * SP-161 — Hours logged against rostered hours per employee per week.
 *
 * For each employee and week, compare the hours logged with the hours rostered.
 * Flag weeks where the gap is above the agreed threshold, and summarise by
 * manager. Read-only; it takes CSV extracts and writes CSV.
 *
 * The repository does not hold hours per shift type or a roster table, so both
 * are inputs. Nothing is assumed:
 *   - shift-hours.csv must map every shift type that appears in the submissions.
 *     An unmapped shift type stops the run; it is never counted as zero hours.
 *   - --threshold-hours is required. There is no default for the agreed threshold.
 *
 * Inputs (UTF-8 CSV, header row; dates YYYY-MM-DD; hours are decimals, at most 2 places):
 *   roster.csv         user_id, manager_id, week_start, rostered_hours
 *                      week_start is the Monday of the week.
 *   submissions.csv    user_id, date, shift_type
 *                      one row per logged day.
 *   shift-hours.csv    shift_type, hours
 *                      hours a single day of that shift type represents.
 *
 * Definitions:
 *   logged hours   sum of shift-hours for the employee's logged days in the ISO week (Mon-Sun).
 *   difference     logged - rostered. Positive means more logged than rostered.
 *   flag           ABOVE  if difference >  threshold
 *                  BELOW  if difference < -threshold
 *                  NO_ROSTER  logged hours in a week with no roster row
 *                  Blank when within threshold.
 *
 * Usage:
 *   node tools/analyst/hours-vs-roster.mjs --roster roster.csv \
 *     --submissions submissions.csv --shift-hours shift-hours.csv \
 *     --threshold-hours 4 --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv, weekStart } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';

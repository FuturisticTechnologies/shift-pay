/**
 * SP-275 — Late-arrival and unpaid-leave deductions recalculated from attendance.
 *
 * Recalculates each deduction for a pay period from the raw attendance records and
 * compares it with the deduction that was applied. Every difference is reported with
 * the likeliest cause. Read-only; it takes CSV extracts and writes CSV.
 *
 * The attendance records, rates and applied deductions are not in the repository, so
 * all three are inputs. Nothing about the policy is assumed:
 *   - --grace-minutes is required.
 *   - --late-basis is required: `full` deducts every minute late once the grace is
 *     exceeded; `excess` deducts only the minutes beyond the grace.
 *
 * Inputs (UTF-8 CSV, header row; dates YYYY-MM-DD, times HH:MM; money and hours at most 2 places):
 *   attendance.csv  worker_id, date, status, scheduled_start, actual_start
 *                   status is present or unpaid_leave. actual_start is blank for unpaid leave.
 *   rates.csv       worker_id, hourly_rate, daily_hours
 *   applied.csv     worker_id, date, deduction_type, amount
 *                   deduction_type is late or unpaid_leave. Several rows for the same worker,
 *                   date and type are added together, so a deduction taken twice shows as such.
 *
 * Definitions:
 *   late minutes   actual_start minus scheduled_start, when positive.
 *   late deduction hourly_rate x deductible minutes / 60, rounded half up to the minor unit.
 *   leave deduction hourly_rate x daily_hours.
 *   difference     applied - expected. Positive means too much was deducted.
 *
 * Usage:
 *   node tools/analyst/deduction-check.mjs --attendance attendance.csv --rates rates.csv \
 *     --applied applied.csv --grace-minutes 5 --late-basis full --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';
import { clockMinutes } from './rounding-break-check.mjs';
import { mulRound } from './rate-change-audit.mjs';

const BASES = ['full', 'excess'];
const TYPES = ['late', 'unpaid_leave'];

export function lateMinutes(scheduled, actual, label) {
  const diff = clockMinutes(actual, `${label} actual_start`) - clockMinutes(scheduled, `${label} scheduled_start`);
  return diff > 0 ? diff : 0;
}

// v1: lateness at or beyond the grace is deducted.
export function deductibleMinutes(late, grace, basis) {
  if (late < grace) return 0;
  return basis === 'full' ? late : late - grace;
}

// rate (minor units) x minutes / 60, half up.
export const lateAmount = (rateMinor, minutes) => (rateMinor * BigInt(minutes) * 2n + 60n) / 120n;

const keyOf = (worker, date, type) => `${worker}|${date}|${type}`;

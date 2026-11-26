/**
 * SP-285 — Data quality scorecard for the shift, timesheet and pay run tables.
 *
 * Runs a fixed catalogue of checks — nulls, duplicates, out-of-range values and broken links
 * between the three tables — and publishes the pass rate of each, the rows that fail, and the
 * workers with the most failures. Read-only; it takes CSV extracts and writes CSV.
 *
 * The three tables are not in the repository as extracts, so they are inputs.
 * --target-pass-pct is required: what pass rate is good enough has no default.
 *
 * Inputs (UTF-8 CSV, header row; dates YYYY-MM-DD; hours and amounts are decimals, at most 2 places):
 *   shifts.csv      shift_id, worker_id, site, start_date, hours
 *   timesheets.csv  timesheet_id, shift_id, worker_id, hours_worked, status
 *   pay-runs.csv    pay_line_id, timesheet_id, worker_id, paid_hours, amount
 *
 * How a check is scored:
 *   Each check tests every row of its table and the row either passes or fails.
 *   pass rate  rows that pass as a percentage of the rows checked, two places, half up.
 *   A check on a value that is blank does not test it: the blank is the failure of the
 *   required-fields check, and counting it again would charge one fault to several checks.
 *   Such a row is not counted as checked by that check.
 *   status     PASS when the pass rate is at or above the target, FAIL below it, NOT_RUN when no
 *              row could be checked.
 *
 * Usage:
 *   node tools/analyst/data-quality-scorecard.mjs --shifts shifts.csv --timesheets timesheets.csv \
 *     --pay-runs pay-runs.csv --target-pass-pct 99 --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SKIP = Symbol('skip');
const ID_COLUMN = { shifts: 'shift_id', timesheets: 'timesheet_id', 'pay-runs': 'pay_line_id' };
const DEFAULT_OFFENDERS = 3;

const blank = (v) => v === undefined || v === '';

// Hundredths, or null when the value is not a decimal with at most two places.
function decimal(v) {
  try {
    return toMinor(v);
  } catch {
    return null;
  }
}

// A date that exists: 2026-09-31 is not one, though Date.parse rolls it over to October.
const validDate = (v) => {
  if (!DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

// Each test returns null for a pass, a short reason for a fail, or SKIP when the value is blank.
const required = (cols) => (row) => {
  const missing = cols.filter((c) => blank(row[c]));
  return missing.length ? `blank: ${missing.join(', ')}` : null;
};

const unique = (col) => (row, ctx) => {
  if (blank(row[col])) return SKIP;
  return ctx.counts[ctx.table].get(row[col]) > 1 ? `${col} ${row[col]} is used by more than one row` : null;
};

// v1: bounds are inclusive at both ends.
const hoursBetween = (col, loExclusive) => (row) => {
  if (blank(row[col])) return SKIP;
  const h = decimal(row[col]);
  if (h === null) return `${col} "${row[col]}" is not a number`;
  const aboveLow = loExclusive ? h > 0n : h >= 0n;
  return aboveLow && h <= 2400n ? null : `${col} ${row[col]} is outside the allowed range`;
};

const linksTo = (col, table) => (row, ctx) => {
  if (blank(row[col])) return SKIP;
  return ctx.byId[table].has(row[col]) ? null : `${col} ${row[col]} is not in ${table}`;
};

const sameWorkerAs = (col, table) => (row, ctx) => {
  const parent = blank(row[col]) || blank(row.worker_id) ? undefined : ctx.byId[table].get(row[col]);
  if (!parent || blank(parent.worker_id)) return SKIP;
  return parent.worker_id === row.worker_id ? null : `worker ${row.worker_id} differs from ${parent.worker_id} on ${table}`;
};

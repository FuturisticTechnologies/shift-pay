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

// A zero-hour shift is wrong, so shifts exclude zero; a timesheet may legitimately record none.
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

export const CHECKS = [
  { id: 'S1', table: 'shifts', name: 'required fields present', test: required(['shift_id', 'worker_id', 'site', 'start_date', 'hours']) },
  { id: 'S2', table: 'shifts', name: 'shift_id is unique', test: unique('shift_id') },
  { id: 'S3', table: 'shifts', name: 'start_date is a real date', test: (r) => (blank(r.start_date) ? SKIP : validDate(r.start_date) ? null : `start_date "${r.start_date}" is not a date`) },
  { id: 'S4', table: 'shifts', name: 'hours are above 0 and at most 24', test: hoursBetween('hours', true) },
  { id: 'T1', table: 'timesheets', name: 'required fields present', test: required(['timesheet_id', 'shift_id', 'worker_id', 'hours_worked', 'status']) },
  { id: 'T2', table: 'timesheets', name: 'timesheet_id is unique', test: unique('timesheet_id') },
  { id: 'T3', table: 'timesheets', name: 'hours_worked are 0 to 24', test: hoursBetween('hours_worked', false) },
  { id: 'T4', table: 'timesheets', name: 'shift_id exists in shifts', test: linksTo('shift_id', 'shifts') },
  { id: 'T5', table: 'timesheets', name: 'worker matches the shift', test: sameWorkerAs('shift_id', 'shifts') },
  { id: 'P1', table: 'pay-runs', name: 'required fields present', test: required(['pay_line_id', 'timesheet_id', 'worker_id', 'paid_hours', 'amount']) },
  { id: 'P2', table: 'pay-runs', name: 'pay_line_id is unique', test: unique('pay_line_id') },
  { id: 'P3', table: 'pay-runs', name: 'paid_hours are 0 to 24', test: hoursBetween('paid_hours', false) },
  { id: 'P4', table: 'pay-runs', name: 'timesheet_id exists in timesheets', test: linksTo('timesheet_id', 'timesheets') },
  { id: 'P5', table: 'pay-runs', name: 'amount is not negative', test: (r) => {
    if (blank(r.amount)) return SKIP;
    const a = decimal(r.amount);
    return a === null ? `amount "${r.amount}" is not a number` : a < 0n ? `amount ${r.amount} is negative` : null;
  } },
];

// Percentage to two places, half up, as text.
const pct = (n, d) => fromMinor(BigInt(Math.floor((n * 20000 + d) / (2 * d))));

export function runScorecard({ shifts, timesheets, payRuns, targetPassPct, offenders = DEFAULT_OFFENDERS }) {
  if (targetPassPct === undefined || targetPassPct === null || targetPassPct === '') {
    throw new Error('targetPassPct is required: the pass rate that is good enough has no default');
  }
  const target = decimal(String(targetPassPct));
  if (target === null || target < 0n || target > 10000n) throw new Error('targetPassPct must be from 0 to 100, at most 2 places');
  const top = Number(offenders);
  if (!Number.isInteger(top) || top < 1) throw new Error('offenders must be a whole number of at least 1');

  const tables = { shifts, timesheets, 'pay-runs': payRuns };
  const ctx = { counts: {}, byId: {} };
  for (const [name, rows] of Object.entries(tables)) {
    const col = ID_COLUMN[name];
    ctx.counts[name] = new Map();
    ctx.byId[name] = new Map();
    for (const r of rows) {
      if (blank(r[col])) continue;
      ctx.counts[name].set(r[col], (ctx.counts[name].get(r[col]) || 0) + 1);
      if (!ctx.byId[name].has(r[col])) ctx.byId[name].set(r[col], r);
    }
  }

  const scorecard = [];
  const failures = [];
  const worst = [];
  for (const check of CHECKS) {
    const rows = tables[check.table];
    let checked = 0;
    let failed = 0;
    const byWorker = new Map();
    rows.forEach((row, i) => {
      const result = check.test(row, { ...ctx, table: check.table });
      if (result === SKIP) return;
      checked += 1;
      if (result === null) return;
      failed += 1;
      const key = blank(row[ID_COLUMN[check.table]]) ? `row ${i + 1}` : row[ID_COLUMN[check.table]];
      failures.push({ check_id: check.id, table: check.table, row_key: key, worker_id: row.worker_id || '', detail: result });
      const w = blank(row.worker_id) ? '(blank)' : row.worker_id;
      byWorker.set(w, (byWorker.get(w) || 0) + 1);
    });
    const passed = checked - failed;
    scorecard.push({
      check_id: check.id, table: check.table, check: check.name, rows_checked: checked, failed,
      pass_rate_pct: checked ? pct(passed, checked) : '',
      status: !checked ? 'NOT_RUN' : passed * 10000 >= Number(target) * checked ? 'PASS' : 'FAIL',
    });
    [...byWorker].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, top)
      .forEach(([worker, n]) => worst.push({ check_id: check.id, table: check.table, worker_id: worker, failed_rows: n }));
  }
  return { scorecard, failures, worst };
}

const SCORECARD_COLUMNS = ['check_id', 'table', 'check', 'rows_checked', 'failed', 'pass_rate_pct', 'status'];
const FAILURE_COLUMNS = ['check_id', 'table', 'row_key', 'worker_id', 'detail'];
const WORST_COLUMNS = ['check_id', 'table', 'worker_id', 'failed_rows'];

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) throw new Error(`unexpected argument ${argv[i]}`);
    out[argv[i].slice(2)] = argv[i + 1];
    i++;
  }
  return out;
}

function main(argv) {
  const args = parseArgs(argv);
  const missing = ['shifts', 'timesheets', 'pay-runs', 'target-pass-pct', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const read = (p) => parseCsv(readFileSync(p, 'utf8'));
  const { scorecard, failures, worst } = runScorecard({
    shifts: read(args.shifts),
    timesheets: read(args.timesheets),
    payRuns: read(args['pay-runs']),
    targetPassPct: args['target-pass-pct'],
    offenders: args.offenders ?? DEFAULT_OFFENDERS,
  });
  mkdirSync(args['out-dir'], { recursive: true });
  const out = (name, rows, cols) => writeFileSync(join(args['out-dir'], name), toCsv(rows, cols));
  out('quality-scorecard.csv', scorecard, SCORECARD_COLUMNS);
  out('quality-failures.csv', failures, FAILURE_COLUMNS);
  out('quality-worst-offenders.csv', worst, WORST_COLUMNS);
  const failing = scorecard.filter((s) => s.status === 'FAIL').length;
  console.log(`${scorecard.length} checks; ${failing} below target; ${failures.length} failing rows.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`data-quality-scorecard: ${err.message}`);
    process.exit(2);
  }
}

/**
 * SP-276 — Pay run exceptions: workers paid zero hours or well above their scheduled hours.
 *
 * For each pay run, lists the workers paid nothing although they were scheduled, and the
 * workers paid well above their schedule. Each is checked against the approved timesheet and
 * approved leave for the run and judged GENUINE (the records support what was paid) or
 * DATA_ERROR (they do not). Read-only; it takes CSV extracts and writes CSV.
 *
 * The pay run, schedule, timesheet and leave extracts are not in the repository, so all are
 * inputs. --above-hours is required: how far above the schedule counts as "well above" has
 * no default.
 *
 * Inputs (UTF-8 CSV, header row; hours are decimals, at most 2 places):
 *   pay-runs.csv    run_id, worker_id, paid_hours
 *   schedule.csv    run_id, worker_id, scheduled_hours
 *   timesheets.csv  run_id, worker_id, timesheet_hours, status
 *   leave.csv       run_id, worker_id, status          (optional)
 *   Only rows with status approved are used from timesheets.csv and leave.csv.
 *
 * Definitions:
 *   ZERO_PAID       scheduled hours above zero and paid hours zero. A scheduled worker with no
 *                   pay run row is treated as paid zero.
 *   ABOVE_EXPECTED  paid hours exceed scheduled hours by more than --above-hours. A worker paid
 *                   but not scheduled has scheduled hours of zero.
 *   GENUINE         zero pay with approved leave or an approved timesheet of zero hours; or pay
 *                   above schedule that the approved timesheet covers.
 *   DATA_ERROR      anything else, with the reason.
 *
 * Usage:
 *   node tools/analyst/payrun-exceptions.mjs --pay-runs pay-runs.csv --schedule schedule.csv \
 *     --timesheets timesheets.csv --leave leave.csv --above-hours 4 --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';

const APPROVED = 'approved';
const keyOf = (run, worker) => `${run}|${worker}`;

// Hours are held in hundredths so the comparisons are exact.
const hours = (value, label) => {
  try {
    return toMinor(value);
  } catch {
    throw new Error(`${label} "${value}" is not an hour value with at most 2 places`);
  }
};

function indexHours(rows, field, label) {
  const m = new Map();
  for (const r of rows) m.set(keyOf(r.run_id, r.worker_id), (m.get(keyOf(r.run_id, r.worker_id)) || 0n) + hours(r[field], label));
  return m;
}

// v1: the verdict for one exception, given what the approved records hold.
export function judge(kind, { paid, timesheet, onLeave }) {
  if (kind === 'ZERO_PAID') {
    if (onLeave) return ['GENUINE', 'approved leave for the run'];
    if (timesheet === null) return ['DATA_ERROR', 'no approved timesheet for the run'];
    if (timesheet === 0n) return ['GENUINE', 'approved timesheet records no hours'];
    return ['DATA_ERROR', `approved timesheet has ${fromMinor(timesheet)} hours but none were paid`];
  }
  if (timesheet === null) return ['DATA_ERROR', 'paid above schedule with no approved timesheet'];
  if (timesheet >= paid) return ['GENUINE', 'approved timesheet covers the hours paid'];
  return ['DATA_ERROR', `paid ${fromMinor(paid)} but the approved timesheet has ${fromMinor(timesheet)}`];
}

export function findExceptions({ payRuns, schedule, timesheets, leave = [], aboveHours }) {
  if (aboveHours === undefined || aboveHours === null || aboveHours === '') {
    throw new Error('aboveHours is required: what counts as well above the schedule has no default');
  }
  const threshold = hours(aboveHours, 'aboveHours');
  if (threshold < 0n) throw new Error('aboveHours must not be negative');

  const paid = indexHours(payRuns, 'paid_hours', 'paid_hours');
  const scheduled = indexHours(schedule, 'scheduled_hours', 'scheduled_hours');
  const approvedSheets = timesheets.filter((t) => t.status === APPROVED);
  const sheetHours = indexHours(approvedSheets, 'timesheet_hours', 'timesheet_hours');
  const leaveKeys = new Set(leave.filter((l) => l.status === APPROVED).map((l) => keyOf(l.run_id, l.worker_id)));

  const rows = [];
  for (const k of [...new Set([...paid.keys(), ...scheduled.keys()])].sort()) {
    const [run, worker] = k.split('|');
    const p = paid.get(k) ?? 0n;
    const s = scheduled.get(k) ?? 0n;
    const kind = s > 0n && p === 0n ? 'ZERO_PAID' : p - s >= threshold && p > s ? 'ABOVE_EXPECTED' : null;
    if (!kind) continue;
    const ts = sheetHours.has(k) ? sheetHours.get(k) : null;
    const [verdict, reason] = judge(kind, { paid: p, timesheet: ts, onLeave: leaveKeys.has(k) });
    rows.push({
      run_id: run, worker_id: worker, exception: kind, scheduled_hours: fromMinor(s), paid_hours: fromMinor(p),
      timesheet_hours: ts === null ? '' : fromMinor(ts), on_leave: leaveKeys.has(k) ? 'Y' : '', verdict, reason,
    });
  }

  const byRun = new Map();
  for (const r of rows) {
    if (!byRun.has(r.run_id)) byRun.set(r.run_id, { run_id: r.run_id, zero_paid: 0, above_expected: 0, genuine: 0, data_errors: 0 });
    const s = byRun.get(r.run_id);
    if (r.exception === 'ZERO_PAID') s.zero_paid += 1;
    else s.above_expected += 1;
    if (r.verdict === 'GENUINE') s.genuine += 1;
    else s.data_errors += 1;
  }
  const summary = [...byRun.values()].sort((a, b) => a.run_id.localeCompare(b.run_id));
  return { rows, summary };
}

const ROW_COLUMNS = [
  'run_id', 'worker_id', 'exception', 'scheduled_hours', 'paid_hours', 'timesheet_hours', 'on_leave', 'verdict', 'reason',
];
const SUMMARY_COLUMNS = ['run_id', 'zero_paid', 'above_expected', 'genuine', 'data_errors'];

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
  const missing = ['pay-runs', 'schedule', 'timesheets', 'above-hours', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const read = (p) => parseCsv(readFileSync(p, 'utf8'));
  const { rows, summary } = findExceptions({
    payRuns: read(args['pay-runs']),
    schedule: read(args.schedule),
    timesheets: read(args.timesheets),
    leave: args.leave && existsSync(args.leave) ? read(args.leave) : [],
    aboveHours: args['above-hours'],
  });
  mkdirSync(args['out-dir'], { recursive: true });
  writeFileSync(join(args['out-dir'], 'payrun-exceptions.csv'), toCsv(rows, ROW_COLUMNS));
  writeFileSync(join(args['out-dir'], 'payrun-exceptions-by-run.csv'), toCsv(summary, SUMMARY_COLUMNS));
  console.log(`${rows.length} exceptions; ${rows.filter((r) => r.verdict === 'DATA_ERROR').length} are data errors.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`payrun-exceptions: ${err.message}`);
    process.exit(2);
  }
}

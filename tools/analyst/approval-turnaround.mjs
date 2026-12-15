/**
 * SP-269 — Timesheet approval turnaround, by manager and week.
 *
 * Measures the time from a timesheet being submitted to its manager approving it, by manager
 * and by the week it was submitted. Read-only; it takes a CSV extract and writes CSV.
 *
 * The approval state lives on the monthly-timesheet row (status, approver, actioned_on), so
 * that row is the input. It is not in the repository, so it is an extract. Nothing is assumed:
 *   - A status the tool does not know stops the run; it is never counted as approved.
 *   - A timesheet actioned before it was submitted stops the run. A negative turnaround is a
 *     data error, not a fast approval.
 *
 * Input (UTF-8 CSV, header row; times YYYY-MM-DD HH:MM, 24 hour, one time zone throughout):
 *   timesheets.csv  timesheet_id, employee_id, manager_id, submitted_on, actioned_on, status, hours
 *                   status is submitted, approved or rejected. actioned_on is blank while submitted.
 *                   hours is the total hours on the timesheet, at most 2 places.
 *
 * Definitions:
 *   turnaround  hours from submitted_on to actioned_on, two places, half up. Measured for
 *               approved timesheets only; a rejection is not an approval.
 *   week        the ISO week the timesheet was submitted in, Monday to Sunday; week_start is the Monday.
 *
 * Usage:
 *   node tools/analyst/approval-turnaround.mjs --timesheets timesheets.csv --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv, weekStart } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';

const STATUSES = ['submitted', 'approved', 'rejected'];
const STAMP_RE = /^(\d{4}-\d{2}-\d{2})[ T]([01]\d|2[0-3]):([0-5]\d)$/;

/** "2026-09-08 14:30" -> { date, minutes } where minutes counts from the epoch in one fixed zone. */
export function parseStamp(value, label) {
  const m = STAMP_RE.exec(String(value ?? '').trim());
  if (!m) throw new Error(`${label} "${value}" is not a time as YYYY-MM-DD HH:MM`);
  const [y, mo, d] = m[1].split('-').map(Number);
  const ms = Date.UTC(y, mo - 1, d, Number(m[2]), Number(m[3]));
  // The round trip rejects a day that exists in no month, such as 2026-02-30.
  if (new Date(ms).toISOString().slice(0, 10) !== m[1]) throw new Error(`${label} "${value}" is not a real date`);
  return { date: m[1], minutes: ms / 60000 };
}

// n / d rounded half up, for non-negative whole numbers.
const roundDiv = (n, d) => Math.floor((2 * n + d) / (2 * d));

/** Minutes as hours at two places, half up: 90 -> "1.50". */
export const hoursText = (minutes) => fromMinor(BigInt(roundDiv(minutes * 100, 60)));

export function median(values) {
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? { num: v[mid], den: 1 } : { num: v[mid - 1] + v[mid], den: 2 };
}

export function parseTimesheets(rows) {
  const seen = new Set();
  return rows.map((r, i) => {
    const where = `timesheets row ${i + 2}`;
    if (!r.timesheet_id) throw new Error(`${where}: timesheet_id is blank`);
    if (seen.has(r.timesheet_id)) throw new Error(`${where}: timesheet_id ${r.timesheet_id} appears twice`);
    seen.add(r.timesheet_id);
    if (!r.manager_id) throw new Error(`${where}: manager_id is blank`);
    if (!STATUSES.includes(r.status)) {
      throw new Error(`${where}: status "${r.status}" is not submitted, approved or rejected`);
    }
    const submitted = parseStamp(r.submitted_on, `${where} submitted_on`);
    let actioned = null;
    if (r.status === 'submitted') {
      if (r.actioned_on) throw new Error(`${where}: a submitted timesheet has an actioned_on`);
    } else {
      if (!r.actioned_on) throw new Error(`${where}: a ${r.status} timesheet has no actioned_on`);
      actioned = parseStamp(r.actioned_on, `${where} actioned_on`);
      if (actioned.minutes < submitted.minutes) {
        throw new Error(`${where}: timesheet ${r.timesheet_id} was actioned before it was submitted`);
      }
    }
    const hours = toMinor(r.hours);
    if (hours < 0n) throw new Error(`${where}: hours "${r.hours}" is negative`);
    return {
      id: r.timesheet_id, employee: r.employee_id, manager: r.manager_id, status: r.status,
      submitted, actioned, hours, week: weekStart(submitted.date),
      turnaround: actioned ? actioned.minutes - submitted.minutes : null,
    };
  });
}

const byKeys = (...fields) => (a, b) => {
  for (const f of fields) {
    const c = String(a[f]).localeCompare(String(b[f]));
    if (c !== 0) return c;
  }
  return 0;
};

export function buildApprovalReport({ timesheets }) {
  const sheets = parseTimesheets(timesheets);

  const groups = new Map();
  for (const t of sheets) {
    const k = `${t.manager}|${t.week}`;
    if (!groups.has(k)) groups.set(k, { manager: t.manager, week: t.week, rows: [] });
    groups.get(k).rows.push(t);
  }

  const weeks = [...groups.values()].map((g) => {
    const approved = g.rows.filter((t) => t.status === 'approved');
    const times = approved.map((t) => t.turnaround);
    const row = {
      manager_id: g.manager, week_start: g.week, submitted: g.rows.length, approved: approved.length,
      rejected: g.rows.filter((t) => t.status === 'rejected').length,
      pending: g.rows.filter((t) => t.status === 'submitted').length,
      average_hours: '', median_hours: '', longest_hours: '',
    };
    if (times.length) {
      const total = times.reduce((n, x) => n + x, 0);
      const med = median(times);
      row.average_hours = fromMinor(BigInt(roundDiv(total * 100, 60 * times.length)));
      row.median_hours = fromMinor(BigInt(roundDiv(med.num * 100, 60 * med.den)));
      row.longest_hours = hoursText(Math.max(...times));
    }
    return row;
  }).sort(byKeys('manager_id', 'week_start'));

  return { weeks, sheets };
}

const WEEK_COLUMNS = [
  'manager_id', 'week_start', 'submitted', 'approved', 'rejected', 'pending',
  'average_hours', 'median_hours', 'longest_hours',
];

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
  const missing = ['timesheets', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const read = (p) => parseCsv(readFileSync(p, 'utf8'));
  const r = buildApprovalReport({ timesheets: read(args.timesheets) });
  mkdirSync(args['out-dir'], { recursive: true });
  writeFileSync(join(args['out-dir'], 'approval-turnaround-weeks.csv'), toCsv(r.weeks, WEEK_COLUMNS));
  console.log(`${r.sheets.length} timesheets; ${r.weeks.length} manager-weeks.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`approval-turnaround: ${err.message}`);
    process.exit(2);
  }
}

/**
 * SP-268 — Overtime and premium shift hours by manager and week.
 *
 * Totals the overtime and premium hours for each manager by week, flags the employees
 * (and so the manager-weeks) whose extra hours in a week are above an agreed threshold,
 * and shows the trend over the last pay periods. Read-only; it takes CSV extracts and
 * writes CSV.
 *
 * The hours source and the pay period calendar are not in the repository, so both are
 * inputs. Nothing is assumed:
 *   - --threshold is required. It is the agreed limit, in hours, on one employee's
 *     overtime plus premium hours in one week. It is not a default of the tool.
 *   - An hours_type the tool does not know stops the run; it is never counted as regular.
 *
 * Inputs (UTF-8 CSV, header row; dates YYYY-MM-DD; hours decimal, at most 2 places):
 *   hours.csv    employee_id, manager_id, date, hours_type, hours
 *                hours_type is regular, overtime or premium. One row per employee per day
 *                per type. Regular rows may be left in the extract; they are not reported.
 *   periods.csv  period_id, start, end
 *                Pay periods, inclusive of both dates, with no overlap.
 *
 * Definitions:
 *   extra        overtime hours plus premium hours.
 *   week         the ISO week, Monday to Sunday; week_start is the Monday.
 *   flagged      an employee-week whose extra hours are above the threshold. Equal to the
 *                threshold is not flagged. A manager-week is FLAGGED when any of its
 *                employees is.
 *   trend        extra hours by pay period for the last --last-periods periods (default 6).
 *   direction    extra hours over the last half of those periods against the first half.
 *
 * Usage:
 *   node tools/analyst/overtime-premium.mjs --hours hours.csv --periods periods.csv \
 *     --threshold 8 [--last-periods 6] --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv, weekStart } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';

const TYPES = ['regular', 'overtime', 'premium'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_LAST_PERIODS = 6;

// The round trip rejects a date that exists in no month, such as 2026-02-30, which Date.parse lets through.
const isDate = (v) => {
  if (!DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

function parseHours(rows) {
  return rows.map((r, i) => {
    const where = `hours row ${i + 2}`;
    if (!r.employee_id) throw new Error(`${where}: employee_id is blank`);
    if (!r.manager_id) throw new Error(`${where}: manager_id is blank`);
    if (!isDate(r.date)) throw new Error(`${where}: date "${r.date}" is not YYYY-MM-DD`);
    if (!TYPES.includes(r.hours_type)) {
      throw new Error(`${where}: hours_type "${r.hours_type}" is not regular, overtime or premium`);
    }
    const hours = toMinor(r.hours);
    if (hours < 0n) throw new Error(`${where}: hours "${r.hours}" is negative`);
    return {
      employee: r.employee_id, manager: r.manager_id, date: r.date,
      week: weekStart(r.date), type: r.hours_type, hours,
    };
  });
}

export function parsePeriods(rows, lastPeriods = DEFAULT_LAST_PERIODS) {
  if (!Number.isInteger(lastPeriods) || lastPeriods < 1) {
    throw new Error(`--last-periods "${lastPeriods}" is not a whole number of at least 1`);
  }
  const periods = rows.map((r, i) => {
    const where = `periods row ${i + 2}`;
    if (!r.period_id) throw new Error(`${where}: period_id is blank`);
    if (!isDate(r.start) || !isDate(r.end)) throw new Error(`${where}: start and end must be YYYY-MM-DD`);
    if (r.end < r.start) throw new Error(`${where}: period ${r.period_id} ends before it starts`);
    return { id: r.period_id, start: r.start, end: r.end };
  }).sort((a, b) => a.start.localeCompare(b.start));
  for (let i = 1; i < periods.length; i++) {
    if (periods[i].start <= periods[i - 1].end) {
      throw new Error(`periods ${periods[i - 1].id} and ${periods[i].id} overlap`);
    }
  }
  return periods.slice(-lastPeriods);
}

// Extra hours over the last half of the periods against the first half; an odd middle
// period is left out. Periods are taken to be the same length.
export function direction(extraByPeriod) {
  const half = Math.floor(extraByPeriod.length / 2);
  if (half < 1) return 'NOT_ENOUGH_PERIODS';
  const sum = (xs) => xs.reduce((n, x) => n + x, 0n);
  const first = sum(extraByPeriod.slice(0, half));
  const last = sum(extraByPeriod.slice(extraByPeriod.length - half));
  return last > first ? 'RISING' : last < first ? 'FALLING' : 'FLAT';
}

const byKeys = (...fields) => (a, b) => {
  for (const f of fields) {
    const c = String(a[f]).localeCompare(String(b[f]));
    if (c !== 0) return c;
  }
  return 0;
};

export function buildOvertimeReport({ hours, periods, threshold, lastPeriods = DEFAULT_LAST_PERIODS }) {
  if (threshold === undefined || threshold === null || threshold === '') {
    throw new Error('--threshold is required: the agreed limit on overtime plus premium hours per employee per week');
  }
  const limit = toMinor(threshold);
  if (limit < 0n) throw new Error(`--threshold "${threshold}" is negative`);
  const entries = parseHours(hours);
  const periodList = parsePeriods(periods, lastPeriods);

  // One bucket per manager, week and employee. An employee who changes manager mid-week
  // is counted under each manager for the hours worked under them.
  const empWeeks = new Map();
  for (const e of entries) {
    const k = `${e.manager}|${e.week}|${e.employee}`;
    if (!empWeeks.has(k)) {
      empWeeks.set(k, { manager: e.manager, week: e.week, employee: e.employee, overtime: 0n, premium: 0n });
    }
    const b = empWeeks.get(k);
    if (e.type === 'overtime') b.overtime += e.hours;
    if (e.type === 'premium') b.premium += e.hours;
  }

  const flagged = [];
  const mgrWeeks = new Map();
  for (const b of empWeeks.values()) {
    const k = `${b.manager}|${b.week}`;
    if (!mgrWeeks.has(k)) {
      mgrWeeks.set(k, { manager: b.manager, week: b.week, employees: 0, overtime: 0n, premium: 0n, flagged: 0 });
    }
    const m = mgrWeeks.get(k);
    const extra = b.overtime + b.premium;
    m.employees += 1;
    m.overtime += b.overtime;
    m.premium += b.premium;
    if (extra > limit) {
      m.flagged += 1;
      flagged.push({
        manager_id: b.manager, week_start: b.week, employee_id: b.employee,
        overtime_hours: fromMinor(b.overtime), premium_hours: fromMinor(b.premium),
        extra_hours: fromMinor(extra), over_threshold_by: fromMinor(extra - limit),
      });
    }
  }

  const weeks = [...mgrWeeks.values()].map((m) => ({
    manager_id: m.manager, week_start: m.week, employees: m.employees,
    overtime_hours: fromMinor(m.overtime), premium_hours: fromMinor(m.premium),
    extra_hours: fromMinor(m.overtime + m.premium), flagged_employees: m.flagged,
    status: m.flagged > 0 ? 'FLAGGED' : 'OK',
  })).sort(byKeys('manager_id', 'week_start'));
  flagged.sort(byKeys('manager_id', 'week_start', 'employee_id'));

  // Trend: by date into pay periods. Hours outside every period are counted in the
  // weekly rows but not in the trend, and reported so the gap is visible.
  const managers = [...new Set(entries.map((e) => e.manager))].sort();
  const cell = new Map();
  let outsidePeriods = 0;
  for (const e of entries) {
    if (e.type === 'regular') continue;
    const p = periodList.find((x) => e.date >= x.start && e.date <= x.end);
    if (!p) {
      outsidePeriods += 1;
      continue;
    }
    const k = `${e.manager}|${p.id}`;
    if (!cell.has(k)) cell.set(k, { overtime: 0n, premium: 0n });
    cell.get(k)[e.type] += e.hours;
  }

  const trend = [];
  const directions = [];
  const extraAll = periodList.map(() => 0n);
  for (const m of managers) {
    let previous = null;
    const extras = periodList.map((p, i) => {
      const c = cell.get(`${m}|${p.id}`) || { overtime: 0n, premium: 0n };
      const extra = c.overtime + c.premium;
      trend.push({
        manager_id: m, period_id: p.id, period_start: p.start, period_end: p.end,
        overtime_hours: fromMinor(c.overtime), premium_hours: fromMinor(c.premium),
        extra_hours: fromMinor(extra), change_hours: previous === null ? '' : fromMinor(extra - previous),
      });
      previous = extra;
      extraAll[i] += extra;
      return extra;
    });
    directions.push({ manager_id: m, periods: periodList.length, direction: direction(extras) });
  }
  directions.push({ manager_id: 'ALL', periods: periodList.length, direction: direction(extraAll) });

  return { weeks, flagged, trend, directions, outsidePeriods };
}

const WEEK_COLUMNS = [
  'manager_id', 'week_start', 'employees', 'overtime_hours', 'premium_hours', 'extra_hours', 'flagged_employees', 'status',
];
const FLAG_COLUMNS = [
  'manager_id', 'week_start', 'employee_id', 'overtime_hours', 'premium_hours', 'extra_hours', 'over_threshold_by',
];
const TREND_COLUMNS = [
  'manager_id', 'period_id', 'period_start', 'period_end', 'overtime_hours', 'premium_hours', 'extra_hours', 'change_hours',
];
const DIRECTION_COLUMNS = ['manager_id', 'periods', 'direction'];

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
  const missing = ['hours', 'periods', 'threshold', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const read = (p) => parseCsv(readFileSync(p, 'utf8'));
  const lastPeriods = args['last-periods'] === undefined ? DEFAULT_LAST_PERIODS : Number(args['last-periods']);
  const r = buildOvertimeReport({
    hours: read(args.hours), periods: read(args.periods), threshold: args.threshold, lastPeriods,
  });
  mkdirSync(args['out-dir'], { recursive: true });
  writeFileSync(join(args['out-dir'], 'overtime-manager-weeks.csv'), toCsv(r.weeks, WEEK_COLUMNS));
  writeFileSync(join(args['out-dir'], 'overtime-flagged-employees.csv'), toCsv(r.flagged, FLAG_COLUMNS));
  writeFileSync(join(args['out-dir'], 'overtime-period-trend.csv'), toCsv(r.trend, TREND_COLUMNS));
  writeFileSync(join(args['out-dir'], 'overtime-direction.csv'), toCsv(r.directions, DIRECTION_COLUMNS));
  const flaggedWeeks = r.weeks.filter((w) => w.status === 'FLAGGED').length;
  console.log(`${r.weeks.length} manager-weeks; ${flaggedWeeks} flagged; ${r.flagged.length} employee-weeks above ${args.threshold} hours.`);
  if (r.outsidePeriods) {
    console.log(`${r.outsidePeriods} overtime or premium rows fall outside the pay periods and are not in the trend.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`overtime-premium: ${err.message}`);
    process.exit(2);
  }
}

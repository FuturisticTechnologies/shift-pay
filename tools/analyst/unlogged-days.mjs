/**
 * SP-159 — Timesheet completion report by manager before cut-off.
 *
 * For each manager, count the employees who still have unlogged working days
 * before the cut-off, show that count by week, and show the change since the
 * last reminder. Run it before each export date and share the managers.csv
 * output with the managers.
 *
 * Read-only. It takes CSV extracts and writes CSV; it never calls the instance.
 *
 * Inputs (UTF-8 CSV with a header row; dates are YYYY-MM-DD):
 *   employees.csv    user_id, employee_name, manager_id, manager_name, active
 *                    active: anything other than "false" counts as active.
 *                    manager_id blank -> reported under UNASSIGNED, never dropped.
 *   submissions.csv  user_id, date
 *                    one row per logged day (x_1995110_shift_0_u_shift_submission).
 *   holidays.csv     date
 *                    optional; weekday holidays are not working days.
 *   previous.csv     manager_id, employees_with_unlogged
 *                    optional; the managers.csv output of the last reminder run.
 *                    Without it the change columns are blank.
 *
 * Definitions (state these in the report, they are business decisions):
 *   working day      Monday to Friday, not in holidays.csv.
 *   unlogged day     a working day from period start to min(period end, cut-off)
 *                    with no submission row for that employee.
 *   week             ISO week, labelled by its Monday.
 *
 * Usage:
 *   node tools/analyst/unlogged-days.mjs --employees employees.csv \
 *     --submissions submissions.csv --holidays holidays.csv \
 *     --period-start 2026-11-01 --period-end 2026-11-30 --cut-off 2026-11-20 \
 *     [--previous previous.csv] --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DAY_MS = 86400000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UNASSIGNED = 'UNASSIGNED';

/** RFC 4180 CSV -> array of objects keyed by the header row. Handles quotes, CRLF and a BOM. */
export function parseCsv(text) {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      row.push(field); field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  const rawHeader = rows.shift() || [];
  const header = rawHeader.map((h) => h.trim());
  return rows
    .filter((r) => r.some((v) => v.trim() !== ''))
    .map((r) => Object.fromEntries(header.map((h, idx) => [h, (r[idx] ?? '').trim()])));
}

function requireDate(value, label) {
  if (!DATE_RE.test(value || '')) throw new Error(`${label} must be YYYY-MM-DD, got "${value}"`);
  const [y, m, d] = value.split('-').map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    throw new Error(`${label} is not a real calendar date: "${value}"`);
  }
  return value;
}

function utcMs(date) {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function isoDate(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Monday of the ISO week containing the date, as YYYY-MM-DD. */
export function weekStart(date) {
  const ms = utcMs(date);
  const dow = new Date(ms).getUTCDay(); // 0 = Sunday
  const offset = dow === 0 ? 6 : dow - 1;
  return isoDate(ms - offset * DAY_MS);
}

export function isWorkingDay(date, holidays) {
  const dow = new Date(utcMs(date)).getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !holidays.has(date);
}

/**
 * Build the report from parsed rows. Pure: no I/O, so the rules can be tested
 * against small fixtures.
 */
export function buildReport({
  employees,
  submissions = [],
  holidays = [],
  periodStart,
  periodEnd,
  cutOff,
  previous = [],
}) {
  requireDate(periodStart, 'periodStart');
  requireDate(periodEnd, 'periodEnd');
  requireDate(cutOff, 'cutOff');
  if (periodStart > periodEnd) throw new Error('periodStart is after periodEnd');
  if (cutOff < periodStart) throw new Error('cutOff is before periodStart: nothing to report');

  // Only days up to the cut-off count as unlogged; days after it are not yet due.
  const lastDay = cutOff < periodEnd ? cutOff : periodEnd;
  const holidaySet = new Set(holidays.map((h) => requireDate(h.date, 'holiday date')));

  const logged = new Set();
  for (const s of submissions) {
    if (s.date >= periodStart && s.date <= periodEnd) logged.add(`${s.user_id}|${s.date}`);
  }

  // Dedupe employees by user_id; the first row wins.
  const people = new Map();
  for (const e of employees) {
    if (!e.user_id || people.has(e.user_id)) continue;
    if (String(e.active).toLowerCase() === 'false') continue;
    people.set(e.user_id, {
      userId: e.user_id,
      managerId: e.manager_id || UNASSIGNED,
      managerName: e.manager_name || (e.manager_id ? e.manager_id : 'Unassigned'),
    });
  }

  const managers = new Map(); // managerId -> stats
  const weeks = new Map();    // `${managerId}|${weekStart}` -> Set of userIds

  const ensureManager = (p) => {
    if (!managers.has(p.managerId)) {
      managers.set(p.managerId, {
        managerId: p.managerId,
        managerName: p.managerName,
        employees: 0,
        employeesWithUnlogged: new Set(),
        unloggedDays: 0,
      });
    }
    return managers.get(p.managerId);
  };

  for (const p of people.values()) {
    const stats = ensureManager(p);
    stats.employees += 1;
    for (let ms = utcMs(periodStart); ms <= utcMs(lastDay); ms += DAY_MS) {
      const date = isoDate(ms);
      if (!isWorkingDay(date, holidaySet)) continue;
      if (logged.has(`${p.userId}|${date}`)) continue;
      stats.unloggedDays += 1;
      stats.employeesWithUnlogged.add(p.userId);
      const key = `${p.managerId}|${weekStart(date)}`;
      if (!weeks.has(key)) weeks.set(key, new Set());
      weeks.get(key).add(p.userId);
    }
  }

  const prior = new Map(previous.map((r) => [r.manager_id, Number(r.employees_with_unlogged)]));

  const managerRows = [...managers.values()]
    .sort((a, b) => a.managerId.localeCompare(b.managerId))
    .map((m) => {
      const current = m.employeesWithUnlogged.size;
      const before = prior.has(m.managerId) ? prior.get(m.managerId) : null;
      return {
        manager_id: m.managerId,
        manager_name: m.managerName,
        employees: m.employees,
        employees_with_unlogged: current,
        unlogged_days: m.unloggedDays,
        previous_employees_with_unlogged: before,
        change_since_last_reminder: before === null ? '' : current - before,
      };
    });

  const weekRows = [...weeks.entries()]
    .map(([key, set]) => {
      const [managerId, week] = key.split('|');
      return { manager_id: managerId, week_start: week, employees_with_unlogged: set.size };
    })
    .sort((a, b) => (a.week_start === b.week_start
      ? a.manager_id.localeCompare(b.manager_id)
      : a.week_start.localeCompare(b.week_start)));

  return { managers: managerRows, weeks: weekRows, lastDay };
}

const COLUMNS = {
  managers: ['manager_id', 'manager_name', 'employees', 'employees_with_unlogged', 'unlogged_days',
    'previous_employees_with_unlogged', 'change_since_last_reminder'],
  weeks: ['manager_id', 'week_start', 'employees_with_unlogged'],
};

function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows, columns) {
  const lines = [columns.join(',')];
  for (const r of rows) lines.push(columns.map((c) => csvCell(r[c])).join(','));
  return lines.join('\n') + '\n';
}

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
  const required = ['employees', 'submissions', 'period-start', 'period-end', 'cut-off', 'out-dir'];
  const missing = required.filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const read = (path) => parseCsv(readFileSync(path, 'utf8'));
  const report = buildReport({
    employees: read(args.employees),
    submissions: read(args.submissions),
    holidays: args.holidays ? read(args.holidays) : [],
    previous: args.previous ? read(args.previous) : [],
    periodStart: args['period-start'],
    periodEnd: args['period-end'],
    cutOff: args['cut-off'],
  });

  mkdirSync(args['out-dir'], { recursive: true });
  writeFileSync(join(args['out-dir'], 'managers.csv'), toCsv(report.managers, COLUMNS.managers));
  writeFileSync(join(args['out-dir'], 'weeks.csv'), toCsv(report.weeks, COLUMNS.weeks));
  console.log(`Unlogged working days counted up to ${report.lastDay}: ` +
    `${report.managers.length} managers, ${report.weeks.length} manager-weeks.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`unlogged-days: ${err.message}`);
    process.exit(2);
  }
}

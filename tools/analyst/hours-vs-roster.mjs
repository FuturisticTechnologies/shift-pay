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

const UNASSIGNED = 'UNASSIGNED';

// Hours are held as hundredths of an hour (BigInt) — the same exact arithmetic as the money code.
const hundredths = (value, label) => {
  try {
    return toMinor(value);
  } catch {
    throw new Error(`${label} "${value}" is not an hour value with at most 2 places`);
  }
};

export function buildHoursReport({ roster, submissions, shiftHours, thresholdHours }) {
  if (thresholdHours === undefined || thresholdHours === null || thresholdHours === '') {
    throw new Error('thresholdHours is required: the agreed threshold has no default');
  }
  const threshold = hundredths(thresholdHours, 'threshold');
  if (threshold < 0n) throw new Error('threshold must not be negative');

  const hoursByType = new Map();
  for (const s of shiftHours) hoursByType.set(s.shift_type, hundredths(s.hours, `hours for ${s.shift_type}`));

  const rosterByKey = new Map();
  const managerOf = new Map();
  for (const r of roster) {
    rosterByKey.set(`${r.user_id}|${r.week_start}`, hundredths(r.rostered_hours, 'rostered_hours'));
    if (r.manager_id) managerOf.set(r.user_id, r.manager_id);
  }

  const logged = new Map(); // `${user}|${week}` -> hundredths
  for (const s of submissions) {
    if (!hoursByType.has(s.shift_type)) {
      throw new Error(`shift type "${s.shift_type}" has no hours in shift-hours.csv; add it before the run`);
    }
    const k = `${s.user_id}|${weekStart(s.date)}`;
    logged.set(k, (logged.get(k) || 0n) + hoursByType.get(s.shift_type));
  }

  const keys = new Set([...rosterByKey.keys(), ...logged.keys()]);
  const rows = [];
  for (const key of keys) {
    const [userId, week] = key.split('|');
    const rostered = rosterByKey.get(key);
    const loggedHours = logged.get(key) || 0n;
    const row = {
      manager_id: managerOf.get(userId) || UNASSIGNED,
      user_id: userId,
      week_start: week,
      rostered_hours: rostered === undefined ? '' : fromMinor(rostered),
      logged_hours: fromMinor(loggedHours),
      difference: '',
      flag: '',
      _rostered: rostered,
      _logged: loggedHours,
    };
    if (rostered === undefined) {
      row.flag = 'NO_ROSTER';
    } else {
      const diff = loggedHours - rostered;
      row.difference = fromMinor(diff);
      if (diff > threshold) row.flag = 'ABOVE';
      else if (diff < -threshold) row.flag = 'BELOW';
    }
    rows.push(row);
  }
  rows.sort((a, b) => (a.manager_id === b.manager_id
    ? (a.week_start === b.week_start ? a.user_id.localeCompare(b.user_id) : a.week_start.localeCompare(b.week_start))
    : a.manager_id.localeCompare(b.manager_id)));

  const byManager = new Map();
  for (const r of rows) {
    if (!byManager.has(r.manager_id)) {
      byManager.set(r.manager_id, { manager_id: r.manager_id, weeks: 0, weeks_flagged: 0, rostered: 0n, logged: 0n });
    }
    const m = byManager.get(r.manager_id);
    m.weeks += 1;
    if (r.flag) m.weeks_flagged += 1;
    m.rostered += r._rostered || 0n;
    m.logged += r._logged;
  }
  const managers = [...byManager.values()]
    .sort((a, b) => a.manager_id.localeCompare(b.manager_id))
    .map((m) => ({
      manager_id: m.manager_id,
      employee_weeks: m.weeks,
      weeks_flagged: m.weeks_flagged,
      rostered_hours: fromMinor(m.rostered),
      logged_hours: fromMinor(m.logged),
    }));

  const weekly = rows.map(({ _rostered, _logged, ...r }) => r);
  return { weekly, managers };
}

const WEEKLY_COLUMNS = ['manager_id', 'user_id', 'week_start', 'rostered_hours', 'logged_hours', 'difference', 'flag'];
const MANAGER_COLUMNS = ['manager_id', 'employee_weeks', 'weeks_flagged', 'rostered_hours', 'logged_hours'];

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
  const missing = ['roster', 'submissions', 'shift-hours', 'threshold-hours', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const read = (p) => parseCsv(readFileSync(p, 'utf8'));
  const report = buildHoursReport({
    roster: read(args.roster),
    submissions: read(args.submissions),
    shiftHours: read(args['shift-hours']),
    thresholdHours: args['threshold-hours'],
  });
  mkdirSync(args['out-dir'], { recursive: true });
  writeFileSync(join(args['out-dir'], 'hours-vs-roster.csv'), toCsv(report.weekly, WEEKLY_COLUMNS));
  writeFileSync(join(args['out-dir'], 'hours-by-manager.csv'), toCsv(report.managers, MANAGER_COLUMNS));
  const flagged = report.weekly.filter((r) => r.flag).length;
  console.log(`${report.weekly.length} employee-weeks compared; ${flagged} flagged.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`hours-vs-roster: ${err.message}`);
    process.exit(2);
  }
}

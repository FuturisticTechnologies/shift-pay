/**
 * SP-269 — Timesheet approval turnaround, by manager and week.
 *
 * Measures the time from a timesheet being submitted to its manager approving it, by manager
 * and by the week it was submitted, flags the approvals that arrived after the cut-off for the
 * export they were meant for, and shows how many hours those approvals affect. Read-only; it
 * takes CSV extracts and writes CSV.
 *
 * The approval state lives on the monthly-timesheet row (status, approver, actioned_on), so
 * that row is the input. The export calendar is not in the repository either. Nothing is assumed:
 *   - A status the tool does not know stops the run; it is never counted as approved.
 *   - A timesheet actioned before it was submitted stops the run. A negative turnaround is a
 *     data error, not a fast approval.
 *   - A timesheet whose export_id is not in cut-offs.csv stops the run; it is never treated as on time.
 *
 * Inputs (UTF-8 CSV, header row; times YYYY-MM-DD HH:MM, 24 hour, one time zone throughout):
 *   timesheets.csv  timesheet_id, employee_id, manager_id, export_id, submitted_on, actioned_on, status, hours
 *                   status is submitted, approved or rejected. actioned_on is blank while submitted.
 *                   export_id is the export the timesheet is meant to be paid in.
 *                   hours is the total hours on the timesheet, at most 2 places.
 *   cut-offs.csv    export_id, export_date, cut_off
 *                   cut_off is the last moment an approval counts for that export; an approval
 *                   at exactly the cut-off is on time. It may not be after the export date.
 *
 * Definitions:
 *   turnaround  hours from submitted_on to actioned_on, two places, half up. Measured for
 *               approved timesheets only; a rejection is not an approval.
 *   week        the ISO week the timesheet was submitted in, Monday to Sunday; week_start is the Monday.
 *   LATE        approved after the cut-off.
 *   PENDING_PAST_CUT_OFF  still submitted, and --as-of is after the cut-off. It has missed the export
 *               unless it is approved and the export is held.
 *   affected    the hours on the timesheets that are LATE or PENDING_PAST_CUT_OFF.
 *
 * Sharing: besides the report, share/manager-<id>.csv holds one manager's own timesheets, still
 * waiting or late first, ready to send before the export. --export-id limits it to one export.
 * The tool writes the files; it does not send them.
 *
 * Usage:
 *   node tools/analyst/approval-turnaround.mjs --timesheets timesheets.csv --cut-offs cut-offs.csv \
 *     [--as-of "2026-09-30 09:00"] [--export-id X1] --out-dir out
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

export function parseCutOffs(rows) {
  const byId = new Map();
  rows.forEach((r, i) => {
    const where = `cut-offs row ${i + 2}`;
    if (!r.export_id) throw new Error(`${where}: export_id is blank`);
    if (byId.has(r.export_id)) throw new Error(`${where}: export_id ${r.export_id} appears twice`);
    const cutOff = parseStamp(r.cut_off, `${where} cut_off`);
    const exportDate = parseStamp(`${r.export_date} 00:00`, `${where} export_date`).date;
    if (cutOff.date > exportDate) throw new Error(`${where}: the cut-off is after the export date`);
    byId.set(r.export_id, { id: r.export_id, exportDate, cutOff });
  });
  return byId;
}

export function parseTimesheets(rows) {
  const seen = new Set();
  return rows.map((r, i) => {
    const where = `timesheets row ${i + 2}`;
    if (!r.timesheet_id) throw new Error(`${where}: timesheet_id is blank`);
    if (seen.has(r.timesheet_id)) throw new Error(`${where}: timesheet_id ${r.timesheet_id} appears twice`);
    seen.add(r.timesheet_id);
    if (!r.manager_id) throw new Error(`${where}: manager_id is blank`);
    if (!r.export_id) throw new Error(`${where}: export_id is blank`);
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
      id: r.timesheet_id, employee: r.employee_id, manager: r.manager_id, exportId: r.export_id,
      status: r.status, submitted, actioned, hours, week: weekStart(submitted.date),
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

const AFFECTED = ['LATE', 'PENDING_PAST_CUT_OFF'];

// How a timesheet stands against the cut-off of its export. `asOf` is a parsed stamp or null.
function classify(t, cutOff, asOf) {
  if (t.status === 'rejected') return 'REJECTED';
  if (t.status === 'approved') return t.actioned.minutes > cutOff.minutes ? 'LATE' : 'ON_TIME';
  return asOf && asOf.minutes > cutOff.minutes ? 'PENDING_PAST_CUT_OFF' : 'PENDING';
}

export function buildApprovalReport({ timesheets, cutOffs, asOf = null }) {
  const sheets = parseTimesheets(timesheets);
  const exportsById = parseCutOffs(cutOffs);
  const asOfStamp = asOf ? parseStamp(asOf, '--as-of') : null;

  for (const t of sheets) {
    const x = exportsById.get(t.exportId);
    if (!x) throw new Error(`timesheet ${t.id}: export_id "${t.exportId}" is not in cut-offs.csv`);
    t.cutOff = x.cutOff;
    t.exportDate = x.exportDate;
    t.standing = classify(t, x.cutOff, asOfStamp);
    t.affected = AFFECTED.includes(t.standing);
  }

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
      after_cut_off: g.rows.filter((t) => t.affected).length,
      hours_affected: fromMinor(g.rows.filter((t) => t.affected).reduce((n, t) => n + t.hours, 0n)),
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

  // One row per timesheet: the evidence behind every count above.
  const detail = sheets.map((t) => ({
    manager_id: t.manager, export_id: t.exportId, export_date: t.exportDate, timesheet_id: t.id,
    employee_id: t.employee, submitted_on: `${t.submitted.date} ${stampTime(t.submitted)}`,
    actioned_on: t.actioned ? `${t.actioned.date} ${stampTime(t.actioned)}` : '',
    cut_off: `${t.cutOff.date} ${stampTime(t.cutOff)}`, status: t.status, standing: t.standing,
    turnaround_hours: t.turnaround === null ? '' : hoursText(t.turnaround),
    hours_after_cut_off: t.standing === 'LATE' ? hoursText(t.actioned.minutes - t.cutOff.minutes) : '',
    timesheet_hours: fromMinor(t.hours),
  })).sort(byKeys('manager_id', 'export_id', 'timesheet_id'));

  // One row per manager per export: what a manager is told before that export.
  const perExport = new Map();
  for (const t of sheets) {
    const k = `${t.manager}|${t.exportId}`;
    if (!perExport.has(k)) {
      perExport.set(k, {
        manager_id: t.manager, export_id: t.exportId, export_date: t.exportDate, timesheets: 0,
        approved_on_time: 0, approved_late: 0, pending_past_cut_off: 0, pending: 0, rejected: 0, affected: 0n,
      });
    }
    const s = perExport.get(k);
    s.timesheets += 1;
    if (t.standing === 'ON_TIME') s.approved_on_time += 1;
    if (t.standing === 'LATE') s.approved_late += 1;
    if (t.standing === 'PENDING_PAST_CUT_OFF') s.pending_past_cut_off += 1;
    if (t.standing === 'PENDING') s.pending += 1;
    if (t.standing === 'REJECTED') s.rejected += 1;
    if (t.affected) s.affected += t.hours;
  }
  const exports = [...perExport.values()].map(({ affected, ...s }) => ({
    ...s, hours_affected: fromMinor(affected),
  })).sort(byKeys('manager_id', 'export_date', 'export_id'));

  return { weeks, detail, exports, sheets };
}

// A manager id becomes part of a file name, so it must be plain.
const SAFE_ID = /^[A-Za-z0-9._-]+$/;

/**
 * One file's worth of rows per manager, for sending before an export. A manager gets their own
 * timesheets and no one else's. With exportId, only the timesheets meant for that export.
 * Rows still waiting or late come first, since those are what the manager can act on.
 */
export function managerShares({ detail, exportId = null }) {
  const order = { PENDING_PAST_CUT_OFF: 0, PENDING: 1, LATE: 2, REJECTED: 3, ON_TIME: 4 };
  const byManager = new Map();
  for (const d of detail) {
    if (exportId && d.export_id !== exportId) continue;
    if (!SAFE_ID.test(d.manager_id)) {
      throw new Error(`manager_id "${d.manager_id}" cannot be used in a file name; use letters, digits, . _ -`);
    }
    if (!byManager.has(d.manager_id)) byManager.set(d.manager_id, []);
    byManager.get(d.manager_id).push(d);
  }
  return [...byManager.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([manager, rows]) => ({
    manager_id: manager,
    file: `manager-${manager}.csv`,
    rows: [...rows].sort((a, b) => order[a.standing] - order[b.standing] || a.timesheet_id.localeCompare(b.timesheet_id)),
  }));
}

const stampTime = (s) => {
  const mins = s.minutes % 1440;
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
};

const WEEK_COLUMNS = [
  'manager_id', 'week_start', 'submitted', 'approved', 'rejected', 'pending',
  'average_hours', 'median_hours', 'longest_hours', 'after_cut_off', 'hours_affected',
];
const DETAIL_COLUMNS = [
  'manager_id', 'export_id', 'export_date', 'timesheet_id', 'employee_id', 'submitted_on', 'actioned_on',
  'cut_off', 'status', 'standing', 'turnaround_hours', 'hours_after_cut_off', 'timesheet_hours',
];
const EXPORT_COLUMNS = [
  'manager_id', 'export_id', 'export_date', 'timesheets', 'approved_on_time', 'approved_late',
  'pending_past_cut_off', 'pending', 'rejected', 'hours_affected',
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
  const missing = ['timesheets', 'cut-offs', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const read = (p) => parseCsv(readFileSync(p, 'utf8'));
  const r = buildApprovalReport({
    timesheets: read(args.timesheets), cutOffs: read(args['cut-offs']), asOf: args['as-of'] || null,
  });
  mkdirSync(args['out-dir'], { recursive: true });
  writeFileSync(join(args['out-dir'], 'approval-turnaround-weeks.csv'), toCsv(r.weeks, WEEK_COLUMNS));
  writeFileSync(join(args['out-dir'], 'approval-timesheets.csv'), toCsv(r.detail, DETAIL_COLUMNS));
  writeFileSync(join(args['out-dir'], 'approval-manager-exports.csv'), toCsv(r.exports, EXPORT_COLUMNS));
  const shares = managerShares({ detail: r.detail, exportId: args['export-id'] || null });
  if (args['export-id'] && !shares.length) throw new Error(`no timesheets are meant for export "${args['export-id']}"`);
  mkdirSync(join(args['out-dir'], 'share'), { recursive: true });
  for (const s of shares) writeFileSync(join(args['out-dir'], 'share', s.file), toCsv(s.rows, DETAIL_COLUMNS));
  const affected = r.detail.filter((d) => d.standing === 'LATE' || d.standing === 'PENDING_PAST_CUT_OFF').length;
  console.log(`${r.sheets.length} timesheets; ${r.weeks.length} manager-weeks; ${affected} after the cut-off.`);
  console.log(`${shares.length} manager files in ${join(args['out-dir'], 'share')}; nothing has been sent.`);
  if (!args['as-of']) console.log('No --as-of given: timesheets still waiting are PENDING, not PENDING_PAST_CUT_OFF.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`approval-turnaround: ${err.message}`);
    process.exit(2);
  }
}

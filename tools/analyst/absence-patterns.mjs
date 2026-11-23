/**
 * SP-281 — Absence and sickness patterns by site, day of week and month.
 *
 * Counts sick days by site and weekday and by site and month, flags sites and workers
 * with an unusual share of Monday or Friday sickness, and totals the cost of the sickness
 * that was paid. Read-only; it takes a CSV extract and writes CSV.
 *
 * The absence extract is not in the repository, so it is an input. Nothing is assumed
 * about what is unusual:
 *   --flag-share-pct  the share of a site's sick days that fall on a Monday or Friday at or
 *                     above which the site is flagged (a whole number, 1 to 100).
 *   --min-days        the fewest sick days that can raise a flag, for a site and for a worker.
 *                     One Monday off is not a pattern.
 *
 * Input (UTF-8 CSV, header row; dates YYYY-MM-DD; paid_amount is a decimal, at most 2 places):
 *   absences.csv  absence_id, worker_id, site, date, absence_type, paid_amount
 *                 absence_type is sick or other. paid_amount is the pay for the day, 0.00 if unpaid.
 *
 * Definitions:
 *   sick day         an absence of type sick. Other absence is counted separately and is not
 *                    part of any pattern or of the sickness cost.
 *   Monday or Friday day  a sick day whose date is a Monday or a Friday.
 *   site flag        sick days >= min-days and the Monday or Friday share >= flag-share-pct.
 *   worker flag      the worker's Monday or Friday sick days >= min-days.
 *   sickness cost    the sum of paid_amount over sick days.
 *
 * Usage:
 *   node tools/analyst/absence-patterns.mjs --absences absences.csv \
 *     --flag-share-pct 55 --min-days 3 --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TYPES = ['sick', 'other'];
// Monday first, as the working week is read.
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function weekdayOf(date) {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return WEEKDAYS[(dow + 6) % 7];
}

const isMonFri = (weekday) => weekday === 'Mon' || weekday === 'Fri';

function checkAbsence(a) {
  if (!TYPES.includes(a.absence_type)) {
    throw new Error(`absence ${a.absence_id}: absence_type "${a.absence_type}" is not sick or other`);
  }
  if (!DATE_RE.test(a.date) || Number.isNaN(Date.parse(`${a.date}T00:00:00Z`))) {
    throw new Error(`absence ${a.absence_id}: date "${a.date}" is not a date as YYYY-MM-DD`);
  }
  return { ...a, weekday: weekdayOf(a.date), month: a.date.slice(0, 7), paid: toMinor(a.paid_amount || '0') };
}

// Percentage to two places, half up, as text.
const pct = (n, d) => fromMinor(BigInt(Math.floor((n * 20000 + d) / (2 * d))));

function groupBy(rows, keyOf) {
  const m = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
}

function wholeNumber(value, name, min, max = Infinity) {
  if (value === undefined || value === null || value === '') throw new Error(`${name} is required: it has no default`);
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`${name} must be a whole number from ${min}${max === Infinity ? ' up' : ` to ${max}`}`);
  }
  return n;
}

export function buildAbsenceReport({ absences, flagSharePct, minDays }) {
  const share = wholeNumber(flagSharePct, 'flagSharePct', 1, 100);
  const min = wholeNumber(minDays, 'minDays', 1);

  // The same worker, date and type twice is one absence recorded twice, not two absences.
  const seen = new Set();
  const rows = absences.map(checkAbsence).filter((r) => {
    const k = `${r.worker_id}|${r.date}|${r.absence_type}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const sick = rows.filter((r) => r.absence_type === 'sick');

  const weekdayRows = [];
  for (const [site, group] of groupBy(sick, (r) => r.site)) {
    for (const day of WEEKDAYS) {
      const n = group.filter((r) => r.weekday === day).length;
      weekdayRows.push({ site, weekday: day, sick_days: n, share_pct: pct(n, group.length) });
    }
  }
  weekdayRows.sort((a, b) => a.site.localeCompare(b.site) || WEEKDAYS.indexOf(a.weekday) - WEEKDAYS.indexOf(b.weekday));

  const monthRows = [];
  const keys = new Set(rows.map((r) => `${r.site}|${r.month}`));
  for (const k of [...keys].sort()) {
    const [site, month] = k.split('|');
    const inMonth = rows.filter((r) => r.site === site && r.month === month);
    const s = inMonth.filter((r) => r.absence_type === 'sick');
    monthRows.push({
      site, month, sick_days: s.length, other_absence_days: inMonth.length - s.length,
      paid_sickness_cost: fromMinor(s.reduce((n, r) => n + r.paid, 0n)),
    });
  }
  monthRows.push({
    site: 'ALL', month: 'ALL', sick_days: sick.length, other_absence_days: rows.length - sick.length,
    paid_sickness_cost: fromMinor(sick.reduce((n, r) => n + r.paid, 0n)),
  });

  const flags = [];
  for (const [site, group] of groupBy(sick, (r) => r.site)) {
    const mf = group.filter((r) => isMonFri(r.weekday)).length;
    if (group.length >= min && mf * 100 >= share * group.length) {
      flags.push({ level: 'SITE', id: site, sick_days: group.length, monday_friday_days: mf, share_pct: pct(mf, group.length), reason: `${pct(mf, group.length)}% of sick days fall on a Monday or Friday` });
    }
  }
  for (const [worker, group] of groupBy(sick, (r) => r.worker_id)) {
    const mf = group.filter((r) => isMonFri(r.weekday)).length;
    if (mf >= min) {
      flags.push({ level: 'WORKER', id: worker, sick_days: group.length, monday_friday_days: mf, share_pct: pct(mf, group.length), reason: `${mf} sick days on a Monday or Friday` });
    }
  }
  flags.sort((a, b) => a.level.localeCompare(b.level) || a.id.localeCompare(b.id));
  return { weekdayRows, monthRows, flags };
}

const WEEKDAY_COLUMNS = ['site', 'weekday', 'sick_days', 'share_pct'];
const MONTH_COLUMNS = ['site', 'month', 'sick_days', 'other_absence_days', 'paid_sickness_cost'];
const FLAG_COLUMNS = ['level', 'id', 'sick_days', 'monday_friday_days', 'share_pct', 'reason'];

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
  const missing = ['absences', 'flag-share-pct', 'min-days', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const report = buildAbsenceReport({
    absences: parseCsv(readFileSync(args.absences, 'utf8')),
    flagSharePct: args['flag-share-pct'],
    minDays: args['min-days'],
  });
  mkdirSync(args['out-dir'], { recursive: true });
  const out = (name, rows, cols) => writeFileSync(join(args['out-dir'], name), toCsv(rows, cols));
  out('absence-by-weekday.csv', report.weekdayRows, WEEKDAY_COLUMNS);
  out('absence-by-month.csv', report.monthRows, MONTH_COLUMNS);
  out('absence-flags.csv', report.flags, FLAG_COLUMNS);
  const total = report.monthRows[report.monthRows.length - 1];
  console.log(`${total.sick_days} sick days, paid sickness cost ${total.paid_sickness_cost}; ${report.flags.length} flags.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`absence-patterns: ${err.message}`);
    process.exit(2);
  }
}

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

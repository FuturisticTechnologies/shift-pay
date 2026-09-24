/**
 * SP-271 — Missed and corrected clock-in and clock-out events by site, shift and week.
 *
 * Counts the clock events that were missed or had to be corrected, gives the rate by
 * site, shift and week, ranks the sites with the highest rates, lists the recorded
 * causes, and says whether the overall rate is rising or falling. Read-only; it takes
 * a CSV extract and writes CSV.
 *
 * The clock-event source is not in the repository, so it is an input. Nothing is assumed:
 *   - --min-punches is required. A site with fewer events than that is listed but not
 *     ranked, so one bad event at a small site cannot top the table.
 *   - An outcome the tool does not know stops the run; it is never counted as OK.
 *
 * Input (UTF-8 CSV, header row; dates YYYY-MM-DD):
 *   punches.csv   punch_id, site, shift, date, direction, outcome, cause
 *                 direction is in or out. outcome is ok, missed or corrected.
 *                 cause is the recorded reason and may be blank for an exception.
 *
 * Definitions:
 *   exception  an event whose outcome is missed or corrected.
 *   rate       exceptions as a percentage of all events, two places, half up.
 *   week       the ISO week, Monday to Sunday; week_start is the Monday.
 *   trend      the rate over the last half of the weeks against the first half.
 *
 * Usage:
 *   node tools/analyst/missed-punches.mjs --punches punches.csv --min-punches 6 --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv, weekStart } from './unlogged-days.mjs';
import { fromMinor } from './export-reconcile.mjs';

const DIRECTIONS = ['in', 'out'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NO_CAUSE = 'not recorded';

// Hundredths of a percent, half up.
const rateHundredths = (n, d) => Math.floor((n * 20000 + d) / (2 * d));
const pct = (n, d) => fromMinor(BigInt(rateHundredths(n, d)));

// v1: anything that is not ok counts as an exception.
const isException = (r) => r.outcome !== 'ok';

function checkPunch(r) {
  if (!DIRECTIONS.includes(r.direction)) {
    throw new Error(`punch ${r.punch_id}: direction "${r.direction}" is not in or out`);
  }
  if (!DATE_RE.test(r.date)) throw new Error(`punch ${r.punch_id}: date "${r.date}" is not YYYY-MM-DD`);
}

function tally(rows) {
  const t = { punches: rows.length, missed_in: 0, missed_out: 0, corrected_in: 0, corrected_out: 0, exceptions: 0 };
  for (const r of rows) {
    if (!isException(r)) continue;
    t.exceptions += 1;
    t[`${r.outcome}_${r.direction}`] += 1;
  }
  return t;
}

function groupBy(rows, keyOf) {
  const m = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
}

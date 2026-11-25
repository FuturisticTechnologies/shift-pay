/**
 * SP-284 — Pay queries by cause: volume, resolution time and what could be removed.
 *
 * Groups worker pay queries by cause, reports the volume and the resolution time of each
 * cause, and names the causes that a data or process fix could remove. Read-only; it takes
 * a CSV extract and writes CSV.
 *
 * The support ticket extract is not in the repository, so it is an input. The cause and the
 * kind of fix are recorded by whoever resolved the ticket; the tool does not infer either.
 *
 * Input (UTF-8 CSV, header row; dates YYYY-MM-DD):
 *   pay-queries.csv  ticket_id, opened_on, resolved_on, cause, fix_type
 *                    resolved_on is blank for a ticket still open.
 *                    fix_type is what would stop the query being raised again:
 *                      data     correct the data at source (a rate, bank details)
 *                      process  change how the work is done (chasing timesheets, run cut-offs)
 *                      worker   explain it to the worker (a payslip not understood)
 *                      none     nothing to remove (a genuine one-off)
 *
 * Definitions:
 *   resolution time  calendar days from opened_on to resolved_on, for resolved tickets only.
 *                    An open ticket has no resolution time and is not averaged as zero.
 *   removable        a ticket whose fix_type is data or process.
 *   top causes       the causes with the most removable tickets; the most resolution days
 *                    wins a tie. --top sets how many (default 3).
 *
 * Usage:
 *   node tools/analyst/pay-queries.mjs --queries pay-queries.csv --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { fromMinor } from './export-reconcile.mjs';
import { daysBetween } from './rate-change-audit.mjs';
import { averageOf } from './scheduled-vs-worked.mjs';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const FIX_TYPES = ['data', 'process', 'worker', 'none'];
const DEFAULT_TOP = 3;

// A date that exists: 2026-09-31 is not one, though Date.parse rolls it over to October.
function checkDate(value, label) {
  const d = new Date(`${value}T00:00:00Z`);
  if (!DATE_RE.test(value) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw new Error(`${label} "${value}" is not a date as YYYY-MM-DD`);
  }
}

function readTicket(t) {
  const label = `ticket ${t.ticket_id}`;
  if (!t.cause) throw new Error(`${label}: cause is blank`);
  if (!FIX_TYPES.includes(t.fix_type)) {
    throw new Error(`${label}: fix_type "${t.fix_type}" is not one of ${FIX_TYPES.join(', ')}`);
  }
  checkDate(t.opened_on, `${label} opened_on`);
  let days = null;
  if (t.resolved_on) {
    checkDate(t.resolved_on, `${label} resolved_on`);
    days = daysBetween(t.opened_on, t.resolved_on);
    if (days < 0) throw new Error(`${label}: resolved_on is before opened_on`);
  }
  // v1: any fix other than none could be removed.
  return { ...t, days, removable: t.fix_type !== 'none' };
}

// Two places, half up. Hundredths are exact for a median of whole days.
const hundredths = (days) => fromMinor(BigInt(days));

export function medianHundredths(sortedDays) {
  const n = sortedDays.length;
  return n % 2 ? sortedDays[(n - 1) / 2] * 100 : (sortedDays[n / 2 - 1] + sortedDays[n / 2]) * 50;
}

// Percentage of a whole, two places, half up.
const pct = (n, d) => fromMinor(BigInt(Math.floor((n * 20000 + d) / (2 * d))));

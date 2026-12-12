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
  // Only a data or process fix removes the cause; explaining a payslip to the worker does not.
  return { ...t, days, removable: t.fix_type === 'data' || t.fix_type === 'process' };
}

// Two places, half up. Hundredths are exact for a median of whole days.
const hundredths = (days) => fromMinor(BigInt(days));

export function medianHundredths(sortedDays) {
  const n = sortedDays.length;
  return n % 2 ? sortedDays[(n - 1) / 2] * 100 : (sortedDays[n / 2 - 1] + sortedDays[n / 2]) * 50;
}

// Percentage of a whole, two places, half up.
const pct = (n, d) => fromMinor(BigInt(Math.floor((n * 20000 + d) / (2 * d))));

export function buildQueryReport({ queries, top = DEFAULT_TOP }) {
  const n = Number(top);
  if (!Number.isInteger(n) || n < 1) throw new Error('top must be a whole number of at least 1');
  const tickets = queries.map(readTicket);

  const resolutionRow = (cause, g, all) => {
    const days = g.filter((t) => t.days !== null).map((t) => t.days).sort((a, b) => a - b);
    return {
      cause, tickets: g.length, share_pct: pct(g.length, all), resolved: days.length, open: g.length - days.length,
      average_days: days.length ? averageOf(BigInt(days.reduce((a, b) => a + b, 0)) * 100n, days.length) : '',
      median_days: days.length ? hundredths(medianHundredths(days)) : '',
      longest_days: days.length ? String(days[days.length - 1]) : '',
    };
  };

  const byCause = new Map();
  for (const t of tickets) {
    if (!byCause.has(t.cause)) byCause.set(t.cause, []);
    byCause.get(t.cause).push(t);
  }
  const causeRows = [...byCause]
    .sort(([a, ga], [b, gb]) => gb.length - ga.length || a.localeCompare(b))
    .map(([cause, g]) => resolutionRow(cause, g, tickets.length));
  if (tickets.length) causeRows.push(resolutionRow('ALL', tickets, tickets.length));

  const fixable = [...byCause].map(([cause, g]) => {
    const removable = g.filter((t) => t.removable);
    const fixes = {};
    for (const t of g) fixes[t.fix_type] = (fixes[t.fix_type] || 0) + 1;
    return {
      cause, removable_tickets: removable.length, removable_share_pct: pct(removable.length, g.length),
      resolution_days: removable.reduce((sum, t) => sum + (t.days ?? 0), 0),
      fix_types: FIX_TYPES.filter((f) => fixes[f]).map((f) => `${f}:${fixes[f]}`).join(' '),
    };
  }).filter((f) => f.removable_tickets > 0)
    .sort((a, b) => b.removable_tickets - a.removable_tickets || b.resolution_days - a.resolution_days || a.cause.localeCompare(b.cause))
    .slice(0, n)
    .map((f, i) => ({ rank: i + 1, ...f }));
  return { causeRows, fixable };
}

const CAUSE_COLUMNS = ['cause', 'tickets', 'share_pct', 'resolved', 'open', 'average_days', 'median_days', 'longest_days'];
const FIXABLE_COLUMNS = ['rank', 'cause', 'removable_tickets', 'removable_share_pct', 'resolution_days', 'fix_types'];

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
  const missing = ['queries', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const { causeRows, fixable } = buildQueryReport({
    queries: parseCsv(readFileSync(args.queries, 'utf8')),
    top: args.top ?? DEFAULT_TOP,
  });
  mkdirSync(args['out-dir'], { recursive: true });
  writeFileSync(join(args['out-dir'], 'pay-queries-by-cause.csv'), toCsv(causeRows, CAUSE_COLUMNS));
  writeFileSync(join(args['out-dir'], 'pay-queries-removable.csv'), toCsv(fixable, FIXABLE_COLUMNS));
  console.log(`${causeRows.length ? causeRows[causeRows.length - 1].tickets : 0} tickets; top removable cause: ${fixable[0]?.cause ?? 'none'}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`pay-queries: ${err.message}`);
    process.exit(2);
  }
}

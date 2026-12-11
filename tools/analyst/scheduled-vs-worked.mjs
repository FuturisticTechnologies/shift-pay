/**
 * SP-283 — Scheduled hours against the hours worked and paid, by worker and site.
 *
 * Compares scheduled hours with worked and paid hours for each worker and site, reports the
 * average and largest weekly variance, and says whether over-scheduling or under-scheduling is
 * the main source of the gap. Read-only; it takes a CSV extract and writes CSV.
 *
 * The weekly hours are not held in the repository in this form, so they are an input.
 * (hours-vs-roster.mjs, SP-161, compares logged hours with the roster by manager and flags
 * weeks above a threshold. This report is about the size and direction of the gap, and adds
 * the hours paid.)
 *
 * Input (UTF-8 CSV, header row; dates YYYY-MM-DD; hours are decimals, at most 2 places):
 *   weekly-hours.csv  worker_id, site, week_start, scheduled_hours, worked_hours, paid_hours
 *                     One row per worker, site and week. A repeat stops the run.
 *
 * Definitions:
 *   variance         worked - scheduled for a week. Positive means the worker worked more than
 *                    they were scheduled: the schedule was too short (under-scheduled).
 *                    Negative means they were scheduled for more than they worked (over-scheduled).
 *   average variance the mean weekly variance over the weeks, two places, half away from zero.
 *   largest variance the week with the greatest variance in size, either way; the earlier week
 *                    wins a tie. Its sign is kept.
 *   paid - worked    what was paid beyond the hours worked; negative means hours worked but not paid.
 *   main source      UNDER_SCHEDULING when the hours worked beyond schedule exceed the hours
 *                    scheduled beyond what was worked, OVER_SCHEDULING when the reverse, otherwise BALANCED.
 *
 * Usage:
 *   node tools/analyst/scheduled-vs-worked.mjs --weekly-hours weekly-hours.csv --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const abs = (x) => (x < 0n ? -x : x);

// total / n to two places, half away from zero.
export function averageOf(total, n) {
  const v = (abs(total) * 2n + BigInt(n)) / (2n * BigInt(n));
  return fromMinor(total < 0n ? -v : v);
}

function readWeek(r, seen) {
  const label = `${r.worker_id} ${r.site} ${r.week_start}`;
  if (!DATE_RE.test(r.week_start) || Number.isNaN(Date.parse(`${r.week_start}T00:00:00Z`))) {
    throw new Error(`${label}: week_start "${r.week_start}" is not a date as YYYY-MM-DD`);
  }
  if (seen.has(label)) throw new Error(`${label} appears more than once`);
  seen.add(label);
  const scheduled = toMinor(r.scheduled_hours);
  const worked = toMinor(r.worked_hours);
  const paid = toMinor(r.paid_hours);
  return { worker: r.worker_id, site: r.site, week: r.week_start, scheduled, worked, paid, variance: worked - scheduled };
}

// The largest variance in size, either way; the earlier week wins a tie.
function largest(rows) {
  return rows.reduce((best, r) => (abs(r.variance) > abs(best.variance) || (abs(r.variance) === abs(best.variance) && r.week < best.week) ? r : best));
}

function summarise(rows) {
  const sum = (k) => rows.reduce((n, r) => n + r[k], 0n);
  const worst = largest(rows);
  return {
    weeks: rows.length,
    scheduled_hours: fromMinor(sum('scheduled')),
    worked_hours: fromMinor(sum('worked')),
    paid_hours: fromMinor(sum('paid')),
    average_variance: averageOf(sum('variance'), rows.length),
    largest_variance: fromMinor(worst.variance),
    largest_week: worst.week,
    paid_minus_worked: fromMinor(sum('paid') - sum('worked')),
  };
}

export function buildHoursGap({ weekly }) {
  const seen = new Set();
  const rows = weekly.map((r) => readWeek(r, seen));

  const groupBy = (keyOf) => {
    const m = new Map();
    for (const r of rows) {
      const k = keyOf(r);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    }
    return m;
  };

  const workers = [...groupBy((r) => `${r.worker}|${r.site}`)]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, g]) => ({ worker_id: k.split('|')[0], site: k.split('|')[1], ...summarise(g) }));
  const sites = [...groupBy((r) => r.site)]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([site, g]) => ({ site, ...summarise(g) }));

  const source = (label, g) => {
    const under = g.filter((r) => r.variance > 0n).reduce((n, r) => n + r.variance, 0n);
    const over = g.filter((r) => r.variance < 0n).reduce((n, r) => n - r.variance, 0n);
    return {
      scope: label,
      under_scheduled_hours: fromMinor(under),
      over_scheduled_hours: fromMinor(over),
      main_source: under > over ? 'UNDER_SCHEDULING' : over > under ? 'OVER_SCHEDULING' : 'BALANCED',
    };
  };
  const sources = [...groupBy((r) => r.site)].sort(([a], [b]) => a.localeCompare(b)).map(([site, g]) => source(site, g));
  sources.push(source('ALL', rows));
  return { workers, sites, sources };
}

const WORKER_COLUMNS = [
  'worker_id', 'site', 'weeks', 'scheduled_hours', 'worked_hours', 'paid_hours', 'average_variance',
  'largest_variance', 'largest_week', 'paid_minus_worked',
];
const SITE_COLUMNS = [
  'site', 'weeks', 'scheduled_hours', 'worked_hours', 'paid_hours', 'average_variance', 'largest_variance',
  'largest_week', 'paid_minus_worked',
];
const SOURCE_COLUMNS = ['scope', 'under_scheduled_hours', 'over_scheduled_hours', 'main_source'];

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
  const missing = ['weekly-hours', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const { workers, sites, sources } = buildHoursGap({ weekly: parseCsv(readFileSync(args['weekly-hours'], 'utf8')) });
  mkdirSync(args['out-dir'], { recursive: true });
  const out = (name, rows, cols) => writeFileSync(join(args['out-dir'], name), toCsv(rows, cols));
  out('hours-gap-by-worker.csv', workers, WORKER_COLUMNS);
  out('hours-gap-by-site.csv', sites, SITE_COLUMNS);
  out('hours-gap-source.csv', sources, SOURCE_COLUMNS);
  console.log(`${workers.length} worker-site rows, ${sites.length} sites; overall the gap is ${sources[sources.length - 1].main_source}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`scheduled-vs-worked: ${err.message}`);
    process.exit(2);
  }
}

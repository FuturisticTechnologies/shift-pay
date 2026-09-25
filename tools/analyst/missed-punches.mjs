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
const OUTCOMES = ['ok', 'missed', 'corrected'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NO_CAUSE = 'not recorded';

// Hundredths of a percent, half up.
const rateHundredths = (n, d) => Math.floor((n * 20000 + d) / (2 * d));
const pct = (n, d) => fromMinor(BigInt(rateHundredths(n, d)));

// Only these two outcomes are exceptions; anything else stops the run in checkPunch.
const isException = (r) => r.outcome === 'missed' || r.outcome === 'corrected';

function checkPunch(r) {
  if (!OUTCOMES.includes(r.outcome)) {
    throw new Error(`punch ${r.punch_id}: outcome "${r.outcome}" is not ok, missed or corrected`);
  }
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

export function buildPunchReport({ punches, minPunches }) {
  if (minPunches === undefined || minPunches === null || minPunches === '') {
    throw new Error('minPunches is required: the volume needed to rank a site has no default');
  }
  const min = Number(minPunches);
  if (!Number.isInteger(min) || min < 1) throw new Error('minPunches must be a whole number of at least 1');

  const rows = punches.map((p) => {
    checkPunch(p);
    return { ...p, week: weekStart(p.date) };
  });

  const weekly = [];
  for (const [key, group] of groupBy(rows, (r) => `${r.site}|${r.shift}|${r.week}`)) {
    const [site, shift, week] = key.split('|');
    const t = tally(group);
    weekly.push({ site, shift, week_start: week, ...t, rate_pct: pct(t.exceptions, t.punches) });
  }
  weekly.sort((a, b) => a.site.localeCompare(b.site) || a.shift.localeCompare(b.shift) || a.week_start.localeCompare(b.week_start));

  const sites = [];
  for (const [site, group] of groupBy(rows, (r) => r.site)) {
    const t = tally(group);
    sites.push({ site, punches: t.punches, exceptions: t.exceptions, rate_pct: pct(t.exceptions, t.punches), rank: '', note: '' });
  }
  const worse = (a, b) => b.exceptions * a.punches - a.exceptions * b.punches
    || b.exceptions - a.exceptions || a.site.localeCompare(b.site);
  const ranked = sites.filter((s) => s.punches >= min).sort(worse);
  ranked.forEach((s, i) => { s.rank = i + 1; });
  for (const s of sites) if (s.punches < min) s.note = 'LOW_VOLUME';
  const siteRows = [...ranked, ...sites.filter((s) => s.punches < min).sort((a, b) => a.site.localeCompare(b.site))];

  const causes = [];
  for (const [key, group] of groupBy(rows.filter(isException), (r) => `${r.site}|${r.cause || NO_CAUSE}`)) {
    const [site, cause] = key.split('|');
    const siteTotal = siteRows.find((s) => s.site === site).exceptions;
    causes.push({ site, cause, events: group.length, share_pct: pct(group.length, siteTotal) });
  }
  causes.sort((a, b) => a.site.localeCompare(b.site) || b.events - a.events || a.cause.localeCompare(b.cause));

  const byWeek = [...groupBy(rows, (r) => r.week)].sort(([a], [b]) => a.localeCompare(b));
  let previous = null;
  const trend = byWeek.map(([week, group]) => {
    const t = tally(group);
    const now = rateHundredths(t.exceptions, t.punches);
    const row = {
      week_start: week, punches: t.punches, exceptions: t.exceptions, rate_pct: fromMinor(BigInt(now)),
      change_pp: previous === null ? '' : fromMinor(BigInt(now - previous)),
    };
    previous = now;
    return row;
  });

  return { weekly, sites: siteRows, causes, trend, direction: direction(trend) };
}

// The last half of the weeks against the first half; an odd middle week is left out.
export function direction(trend) {
  const half = Math.floor(trend.length / 2);
  if (half < 1) return 'NOT_ENOUGH_WEEKS';
  const sum = (weeks, k) => weeks.reduce((n, w) => n + w[k], 0);
  const first = trend.slice(0, half);
  const last = trend.slice(trend.length - half);
  const cmp = sum(last, 'exceptions') * sum(first, 'punches') - sum(first, 'exceptions') * sum(last, 'punches');
  return cmp > 0 ? 'RISING' : cmp < 0 ? 'FALLING' : 'FLAT';
}

const WEEKLY_COLUMNS = [
  'site', 'shift', 'week_start', 'punches', 'missed_in', 'missed_out', 'corrected_in', 'corrected_out', 'exceptions', 'rate_pct',
];
const SITE_COLUMNS = ['rank', 'site', 'punches', 'exceptions', 'rate_pct', 'note'];
const CAUSE_COLUMNS = ['site', 'cause', 'events', 'share_pct'];
const TREND_COLUMNS = ['week_start', 'punches', 'exceptions', 'rate_pct', 'change_pp'];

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
  const missing = ['punches', 'min-punches', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const report = buildPunchReport({
    punches: parseCsv(readFileSync(args.punches, 'utf8')),
    minPunches: args['min-punches'],
  });
  mkdirSync(args['out-dir'], { recursive: true });
  const out = (name, rows, cols) => writeFileSync(join(args['out-dir'], name), toCsv(rows, cols));
  out('punch-weekly.csv', report.weekly, WEEKLY_COLUMNS);
  out('punch-site-ranking.csv', report.sites, SITE_COLUMNS);
  out('punch-causes.csv', report.causes, CAUSE_COLUMNS);
  out('punch-trend.csv', report.trend, TREND_COLUMNS);
  console.log(`${report.sites.length} sites, ${report.trend.length} weeks; overall rate is ${report.direction}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`missed-punches: ${err.message}`);
    process.exit(2);
  }
}

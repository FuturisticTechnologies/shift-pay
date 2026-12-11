/**
 * SP-274 — Shift swap and cover requests: volume, decisions, time to decision, paid hours.
 *
 * Counts the requests raised, approved, rejected and still pending by site and week,
 * measures how long a decision takes, and shows how many approved requests changed
 * the paid hours. Read-only; it takes a CSV extract and writes CSV.
 *
 * The request source is not in the repository, so it is an input.
 *
 * Input (UTF-8 CSV, header row; times 'YYYY-MM-DD HH:MM'; hours are decimals, at most 2 places):
 *   requests.csv  request_id, request_type, site, raised_on, status, decided_on,
 *                 paid_hours_before, paid_hours_after
 *                 request_type is swap or cover. status is approved, rejected or pending.
 *                 decided_on is blank for a pending request and required otherwise.
 *                 paid_hours_before and _after are the paid hours of the people affected, before
 *                 the request and after it was applied; they are required for an approved request.
 *
 * Definitions:
 *   week            the ISO week of raised_on, Monday to Sunday; week_start is the Monday.
 *   time to decision  hours from raised_on to decided_on, for approved and rejected requests.
 *                   Pending requests have no decision time and are not in the average.
 *   changed paid hours  an approved request whose hours after differ from the hours before.
 *
 * Usage:
 *   node tools/analyst/swap-requests.mjs --requests requests.csv --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv, weekStart } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';

const TYPES = ['swap', 'cover'];
const STATUSES = ['approved', 'rejected', 'pending'];
const STAMP_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

const stampMs = (s) => Date.parse(`${s.replace(' ', 'T')}:00Z`);

function stamp(value, label) {
  if (!STAMP_RE.test(value) || Number.isNaN(stampMs(value))) {
    throw new Error(`${label} "${value}" is not 'YYYY-MM-DD HH:MM'`);
  }
  return stampMs(value);
}

export function checkRequest(r) {
  const label = `request ${r.request_id}`;
  if (!TYPES.includes(r.request_type)) throw new Error(`${label}: request_type "${r.request_type}" is not swap or cover`);
  if (!STATUSES.includes(r.status)) throw new Error(`${label}: status "${r.status}" is not approved, rejected or pending`);
  const raised = stamp(r.raised_on, `${label} raised_on`);
  let minutes = null;
  if (r.status === 'pending') {
    if (r.decided_on) throw new Error(`${label}: a pending request has a decided_on`);
  } else {
    if (!r.decided_on) throw new Error(`${label}: ${r.status} but decided_on is blank`);
    minutes = (stamp(r.decided_on, `${label} decided_on`) - raised) / 60000;
    if (minutes < 0) throw new Error(`${label}: decided_on is before raised_on`);
  }
  let change = null;
  if (r.status === 'approved') {
    if (!r.paid_hours_before || !r.paid_hours_after) {
      throw new Error(`${label}: an approved request needs paid_hours_before and paid_hours_after`);
    }
    change = toMinor(r.paid_hours_after) - toMinor(r.paid_hours_before);
  }
  return { ...r, week: weekStart(r.raised_on.slice(0, 10)), minutes, change };
}

// Hours to two places, half up, from minutes held as an exact fraction num/den.
const hoursFromMinutes = (num, den) => fromMinor(BigInt(Math.floor((num * 200 + 60 * den) / (120 * den))));

// Returns the median doubled, so an even count keeps its half minute.
function medianTimes2(sorted) {
  const n = sorted.length;
  return n % 2 ? sorted[(n - 1) / 2] * 2 : sorted[n / 2] + sorted[n / 2 - 1];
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

export function buildSwapReport({ requests }) {
  const rows = requests.map(checkRequest);

  const weekly = [];
  for (const [key, group] of groupBy(rows, (r) => `${r.site}|${r.week}|${r.request_type}`)) {
    const [site, week, type] = key.split('|');
    const count = (s) => group.filter((r) => r.status === s).length;
    weekly.push({
      site, week_start: week, request_type: type, raised: group.length,
      approved: count('approved'), rejected: count('rejected'), pending: count('pending'),
    });
  }
  weekly.sort((a, b) => a.site.localeCompare(b.site) || a.week_start.localeCompare(b.week_start) || a.request_type.localeCompare(b.request_type));

  const decisionRow = (site, type, group) => {
    const times = group.filter((r) => r.minutes !== null).map((r) => r.minutes).sort((a, b) => a - b);
    if (times.length === 0) return { site, request_type: type, decided: 0, average_hours: '', median_hours: '', longest_hours: '' };
    const sum = times.reduce((a, b) => a + b, 0);
    return {
      site, request_type: type, decided: times.length,
      average_hours: hoursFromMinutes(sum, times.length),
      median_hours: hoursFromMinutes(medianTimes2(times), 2),
      longest_hours: hoursFromMinutes(times[times.length - 1], 1),
    };
  };
  const decisions = [];
  for (const [key, group] of groupBy(rows, (r) => `${r.site}|${r.request_type}`)) {
    const [site, type] = key.split('|');
    decisions.push(decisionRow(site, type, group));
  }
  for (const [type, group] of groupBy(rows, (r) => r.request_type)) decisions.push(decisionRow('ALL', type, group));
  decisions.sort((a, b) => (a.site === 'ALL') - (b.site === 'ALL') || a.site.localeCompare(b.site) || a.request_type.localeCompare(b.request_type));

  const paid = [];
  for (const [type, group] of groupBy(rows, (r) => r.request_type)) {
    const approved = group.filter((r) => r.status === 'approved');
    const changed = approved.filter((r) => r.change !== 0n);
    paid.push({
      request_type: type, approved: approved.length, changed_paid_hours: changed.length,
      net_paid_hours_change: fromMinor(approved.reduce((n, r) => n + r.change, 0n)),
    });
  }
  paid.sort((a, b) => a.request_type.localeCompare(b.request_type));
  return { weekly, decisions, paid };
}

const WEEKLY_COLUMNS = ['site', 'week_start', 'request_type', 'raised', 'approved', 'rejected', 'pending'];
const DECISION_COLUMNS = ['site', 'request_type', 'decided', 'average_hours', 'median_hours', 'longest_hours'];
const PAID_COLUMNS = ['request_type', 'approved', 'changed_paid_hours', 'net_paid_hours_change'];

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
  const missing = ['requests', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const report = buildSwapReport({ requests: parseCsv(readFileSync(args.requests, 'utf8')) });
  mkdirSync(args['out-dir'], { recursive: true });
  const out = (name, rows, cols) => writeFileSync(join(args['out-dir'], name), toCsv(rows, cols));
  out('swap-weekly.csv', report.weekly, WEEKLY_COLUMNS);
  out('swap-decision-time.csv', report.decisions, DECISION_COLUMNS);
  out('swap-paid-hours.csv', report.paid, PAID_COLUMNS);
  const raised = report.weekly.reduce((n, w) => n + w.raised, 0);
  console.log(`${raised} requests across ${report.weekly.length} site-week-type rows.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`swap-requests: ${err.message}`);
    process.exit(2);
  }
}

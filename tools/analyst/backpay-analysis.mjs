/**
 * SP-282 — Retroactive pay adjustments and back-pay impact.
 *
 * Lists the adjustments made after a pay run closed, groups them by cause, reports how
 * many workers and how much money each cause affected, and shows whether the volume is
 * falling month by month. Read-only; it takes a CSV extract and writes CSV.
 *
 * The adjustment extract is not in the repository, so it is an input.
 *
 * Input (UTF-8 CSV, header row; dates YYYY-MM-DD; amount is a signed decimal, at most 2 places):
 *   adjustments.csv  adjustment_id, worker_id, pay_run_id, closed_on, adjusted_on, cause, amount
 *                    closed_on is when the pay run closed; adjusted_on is when the adjustment
 *                    was made. A positive amount is back pay owed to the worker; a negative
 *                    amount is a clawback. A blank cause is reported as unspecified.
 *
 * Definitions:
 *   retroactive   adjusted_on is after closed_on. An adjustment made on or before the day the
 *                 run closed is part of the run, not a correction to it, and is left out.
 *   workers       distinct workers, not adjustments: one worker adjusted three times counts once.
 *   month         the month of adjusted_on: when the correction was made, not the month it corrects.
 *   trend         the number of adjustments in the last half of the months against the first
 *                 half. The months run unbroken from the first to the last month in the data,
 *                 so a month with none counts as zero. An odd middle month is left out.
 *
 * Usage:
 *   node tools/analyst/backpay-analysis.mjs --adjustments adjustments.csv --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';
import { daysBetween } from './rate-change-audit.mjs';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UNSPECIFIED = 'unspecified';

function checkDate(value, label) {
  if (!DATE_RE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    throw new Error(`${label} "${value}" is not a date as YYYY-MM-DD`);
  }
}

export function monthsBetween(first, last) {
  const months = [];
  let [y, m] = first.split('-').map(Number);
  const [ly, lm] = last.split('-').map(Number);
  while (y < ly || (y === ly && m <= lm)) {
    months.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return months;
}

// The last half of the months against the first half; an odd middle month is left out.
export function trendOf(counts) {
  const half = Math.floor(counts.length / 2);
  if (half < 1) return 'NOT_ENOUGH_MONTHS';
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const first = sum(counts.slice(0, half));
  const last = sum(counts.slice(counts.length - half));
  return last > first ? 'RISING' : last < first ? 'FALLING' : 'FLAT';
}

// Two places, half up, from a total and a count.
const average = (total, n) => fromMinor(BigInt(Math.floor((total * 200 + n) / (2 * n))));

function readAdjustment(a) {
  const label = `adjustment ${a.adjustment_id}`;
  checkDate(a.closed_on, `${label} closed_on`);
  checkDate(a.adjusted_on, `${label} adjusted_on`);
  return {
    ...a, cause: a.cause || UNSPECIFIED, amountMinor: toMinor(a.amount),
    month: a.adjusted_on.slice(0, 7), daysAfter: daysBetween(a.closed_on, a.adjusted_on),
  };
}

export function buildBackpayReport({ adjustments }) {
  const all = adjustments.map(readAdjustment);
  const rows = all.filter((a) => a.daysAfter > 0);
  const excluded = all.length - rows.length;
  if (rows.length === 0) return { byCause: [], byMonth: [], byCauseMonth: [], excluded, trend: 'NOT_ENOUGH_MONTHS' };

  const months = monthsBetween(rows.map((r) => r.month).sort()[0], rows.map((r) => r.month).sort().pop());
  const countsFor = (subset) => months.map((m) => subset.filter((r) => r.month === m).length);

  const causes = [...new Set(rows.map((r) => r.cause))];
  const byCause = causes.map((cause) => {
    const g = rows.filter((r) => r.cause === cause);
    const backPay = g.filter((r) => r.amountMinor > 0n).reduce((n, r) => n + r.amountMinor, 0n);
    const clawbacks = g.filter((r) => r.amountMinor < 0n).reduce((n, r) => n + r.amountMinor, 0n);
    return {
      cause, adjustments: g.length, workers: new Set(g.map((r) => r.worker_id)).size, back_pay: fromMinor(backPay), clawbacks: fromMinor(clawbacks),
      net_amount: fromMinor(backPay + clawbacks), avg_days_after_close: average(g.reduce((n, r) => n + r.daysAfter, 0), g.length),
      trend: trendOf(countsFor(g)), size: backPay - clawbacks,
    };
  }).sort((a, b) => (a.size === b.size ? a.cause.localeCompare(b.cause) : a.size > b.size ? -1 : 1))
    .map(({ size, ...c }) => c);

  let previous = null;
  const byMonth = months.map((month) => {
    const g = rows.filter((r) => r.month === month);
    const row = {
      month, adjustments: g.length, workers: new Set(g.map((r) => r.worker_id)).size,
      net_amount: fromMinor(g.reduce((n, r) => n + r.amountMinor, 0n)), change_adjustments: previous === null ? '' : String(g.length - previous),
    };
    previous = g.length;
    return row;
  });

  const byCauseMonth = [];
  for (const cause of causes.sort()) {
    for (const month of months) {
      byCauseMonth.push({ cause, month, adjustments: rows.filter((r) => r.cause === cause && r.month === month).length });
    }
  }
  return { byCause, byMonth, byCauseMonth, excluded, trend: trendOf(countsFor(rows)) };
}

const CAUSE_COLUMNS = ['cause', 'adjustments', 'workers', 'back_pay', 'clawbacks', 'net_amount', 'avg_days_after_close', 'trend'];
const MONTH_COLUMNS = ['month', 'adjustments', 'workers', 'net_amount', 'change_adjustments'];
const CAUSE_MONTH_COLUMNS = ['cause', 'month', 'adjustments'];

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
  const missing = ['adjustments', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const report = buildBackpayReport({ adjustments: parseCsv(readFileSync(args.adjustments, 'utf8')) });
  mkdirSync(args['out-dir'], { recursive: true });
  const out = (name, rows, cols) => writeFileSync(join(args['out-dir'], name), toCsv(rows, cols));
  out('backpay-by-cause.csv', report.byCause, CAUSE_COLUMNS);
  out('backpay-by-month.csv', report.byMonth, MONTH_COLUMNS);
  out('backpay-cause-by-month.csv', report.byCauseMonth, CAUSE_MONTH_COLUMNS);
  const total = report.byCause.reduce((n, c) => n + c.adjustments, 0);
  console.log(`${total} retroactive adjustments (${report.excluded} not after close); volume is ${report.trend}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`backpay-analysis: ${err.message}`);
    process.exit(2);
  }
}

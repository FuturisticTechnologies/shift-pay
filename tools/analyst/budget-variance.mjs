/**
 * SP-280 — Labour cost against budget by site and month, with the variance explained.
 *
 * Compares the actual labour cost from the pay runs with the budgeted cost for each site
 * and month, splits the variance into an hours effect, a rate effect and an overtime
 * effect, and ranks the sites by the size of their variance. Read-only; it takes CSV
 * extracts and writes CSV.
 *
 * The pay run totals and the budget are not in the repository, so both are inputs.
 *
 * Inputs (UTF-8 CSV, header row; month YYYY-MM; hours and rates are decimals, at most 2 places):
 *   actuals.csv  site, month, regular_hours, regular_rate, overtime_hours, overtime_rate
 *   budget.csv   site, month, regular_hours, regular_rate, overtime_hours, overtime_rate
 *   One row per site and month in each file. A repeated site and month stops the run.
 *
 * Definitions (variance is actual minus budget, so a positive variance is an overspend):
 *   cost            hours x rate, to the minor unit, half away from zero; regular and overtime
 *                   are costed separately.
 *   hours effect    (actual regular hours - budget regular hours) x budget regular rate.
 *   rate effect     the rest of the regular cost variance: roughly (actual rate - budget rate)
 *                   x actual regular hours, with the rounding left in it so the three effects
 *                   always add up to the variance exactly.
 *   overtime effect actual overtime cost - budget overtime cost.
 *   NO_BUDGET       actual cost with no budget row. The hours effect carries the whole cost.
 *   NO_ACTUAL       budget with no actual row. The hours effect is the budget, negated.
 *
 * Usage:
 *   node tools/analyst/budget-variance.mjs --actuals actuals.csv --budget budget.csv --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';
import { mulRound } from './rate-change-audit.mjs';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function indexRows(rows, label) {
  const m = new Map();
  for (const r of rows) {
    if (!MONTH_RE.test(r.month)) throw new Error(`${label}: month "${r.month}" for ${r.site} is not YYYY-MM`);
    const k = `${r.site}|${r.month}`;
    if (m.has(k)) throw new Error(`${label}: ${r.site} ${r.month} appears more than once`);
    m.set(k, {
      regHours: toMinor(r.regular_hours), regRate: toMinor(r.regular_rate),
      otHours: toMinor(r.overtime_hours), otRate: toMinor(r.overtime_rate),
    });
  }
  return m;
}

const regularCost = (x) => mulRound(x.regRate, x.regHours);
const overtimeCost = (x) => mulRound(x.otRate, x.otHours);

// Signed percentage to two places, half away from zero. Blank when the base is zero.
export function percent(n, d) {
  if (d === 0n) return '';
  const neg = (n < 0n) !== (d < 0n);
  const a = n < 0n ? -n : n;
  const b = d < 0n ? -d : d;
  const v = (a * 20000n + b) / (2n * b);
  return fromMinor(neg ? -v : v);
}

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

// A missing side is treated as zero hours at the other side's rate, so its whole cost lands in the hours effect.
export function variance(actual, budget) {
  const a = actual ?? { regHours: 0n, regRate: budget.regRate, otHours: 0n, otRate: budget.otRate };
  const b = budget ?? { regHours: 0n, regRate: a.regRate, otHours: 0n, otRate: a.otRate };
  const actualCost = regularCost(a) + overtimeCost(a);
  const budgetCost = regularCost(b) + overtimeCost(b);
  const hoursEffect = mulRound(b.regRate, a.regHours - b.regHours);
  const overtimeEffect = overtimeCost(a) - overtimeCost(b);
  const rateEffect = regularCost(a) - regularCost(b) - hoursEffect;
  return { actualCost, budgetCost, total: actualCost - budgetCost, hoursEffect, rateEffect, overtimeEffect };
}

export function buildVariance({ actuals, budget }) {
  const act = indexRows(actuals, 'actuals');
  const bud = indexRows(budget, 'budget');
  const rows = [];
  for (const k of [...new Set([...act.keys(), ...bud.keys()])].sort()) {
    const [site, month] = k.split('|');
    const v = variance(act.get(k), bud.get(k));
    rows.push({
      site, month, v,
      status: !bud.has(k) ? 'NO_BUDGET' : !act.has(k) ? 'NO_ACTUAL' : 'OK',
    });
  }

  const monthRows = rows.map(({ site, month, v, status }) => ({
    site, month, budget: fromMinor(v.budgetCost), actual: fromMinor(v.actualCost), variance: fromMinor(v.total),
    variance_pct: percent(v.total, v.budgetCost), hours_effect: fromMinor(v.hoursEffect),
    rate_effect: fromMinor(v.rateEffect), overtime_effect: fromMinor(v.overtimeEffect), status,
  }));

  const bySite = new Map();
  for (const r of rows) {
    if (!bySite.has(r.site)) bySite.set(r.site, { site: r.site, budgetCost: 0n, actualCost: 0n, total: 0n, hoursEffect: 0n, rateEffect: 0n, overtimeEffect: 0n });
    const s = bySite.get(r.site);
    for (const k of ['budgetCost', 'actualCost', 'total', 'hoursEffect', 'rateEffect', 'overtimeEffect']) s[k] += r.v[k];
  }
  // Ranked by the size of the variance, either way: a large underspend is as much a finding as an overspend.
  const size = (s) => (s.total < 0n ? -s.total : s.total);
  const ranked = [...bySite.values()].sort((a, b) => (size(a) === size(b) ? a.site.localeCompare(b.site) : size(a) > size(b) ? -1 : 1));
  const siteRows = ranked.map((s, i) => ({
    rank: i + 1, site: s.site, budget: fromMinor(s.budgetCost), actual: fromMinor(s.actualCost), variance: fromMinor(s.total),
    variance_pct: percent(s.total, s.budgetCost), hours_effect: fromMinor(s.hoursEffect),
    rate_effect: fromMinor(s.rateEffect), overtime_effect: fromMinor(s.overtimeEffect),
    direction: s.total > 0n ? 'OVER' : s.total < 0n ? 'UNDER' : 'ON_BUDGET',
  }));
  return { monthRows, siteRows };
}

const MONTH_COLUMNS = [
  'site', 'month', 'budget', 'actual', 'variance', 'variance_pct', 'hours_effect', 'rate_effect', 'overtime_effect', 'status',
];
const SITE_COLUMNS = [
  'rank', 'site', 'budget', 'actual', 'variance', 'variance_pct', 'hours_effect', 'rate_effect', 'overtime_effect', 'direction',
];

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
  const missing = ['actuals', 'budget', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const read = (p) => parseCsv(readFileSync(p, 'utf8'));
  const { monthRows, siteRows } = buildVariance({ actuals: read(args.actuals), budget: read(args.budget) });
  mkdirSync(args['out-dir'], { recursive: true });
  writeFileSync(join(args['out-dir'], 'variance-by-site-month.csv'), toCsv(monthRows, MONTH_COLUMNS));
  writeFileSync(join(args['out-dir'], 'variance-by-site.csv'), toCsv(siteRows, SITE_COLUMNS));
  console.log(`${monthRows.length} site-months compared across ${siteRows.length} sites.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`budget-variance: ${err.message}`);
    process.exit(2);
  }
}

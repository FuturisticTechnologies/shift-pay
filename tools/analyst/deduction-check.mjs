/**
 * SP-275 — Late-arrival and unpaid-leave deductions recalculated from attendance.
 *
 * Recalculates each deduction for a pay period from the raw attendance records and
 * compares it with the deduction that was applied. Every difference is reported with
 * the likeliest cause. Read-only; it takes CSV extracts and writes CSV.
 *
 * The attendance records, rates and applied deductions are not in the repository, so
 * all three are inputs. Nothing about the policy is assumed:
 *   - --grace-minutes is required.
 *   - --late-basis is required: `full` deducts every minute late once the grace is
 *     exceeded; `excess` deducts only the minutes beyond the grace.
 *
 * Inputs (UTF-8 CSV, header row; dates YYYY-MM-DD, times HH:MM; money and hours at most 2 places):
 *   attendance.csv  worker_id, date, status, scheduled_start, actual_start
 *                   status is present or unpaid_leave. actual_start is blank for unpaid leave.
 *   rates.csv       worker_id, hourly_rate, daily_hours
 *   applied.csv     worker_id, date, deduction_type, amount
 *                   deduction_type is late or unpaid_leave. Several rows for the same worker,
 *                   date and type are added together, so a deduction taken twice shows as such.
 *
 * Definitions:
 *   late minutes   actual_start minus scheduled_start, when positive.
 *   late deduction hourly_rate x deductible minutes / 60, rounded half up to the minor unit.
 *   leave deduction hourly_rate x daily_hours.
 *   difference     applied - expected. Positive means too much was deducted.
 *
 * Usage:
 *   node tools/analyst/deduction-check.mjs --attendance attendance.csv --rates rates.csv \
 *     --applied applied.csv --grace-minutes 5 --late-basis full --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';
import { clockMinutes } from './rounding-break-check.mjs';
import { mulRound } from './rate-change-audit.mjs';

const BASES = ['full', 'excess'];
const TYPES = ['late', 'unpaid_leave'];

export function lateMinutes(scheduled, actual, label) {
  const diff = clockMinutes(actual, `${label} actual_start`) - clockMinutes(scheduled, `${label} scheduled_start`);
  return diff > 0 ? diff : 0;
}

// Lateness up to and including the grace is not deducted.
export function deductibleMinutes(late, grace, basis) {
  if (late <= grace) return 0;
  return basis === 'full' ? late : late - grace;
}

// rate (minor units) x minutes / 60, half up.
export const lateAmount = (rateMinor, minutes) => (rateMinor * BigInt(minutes) * 2n + 60n) / 120n;

const keyOf = (worker, date, type) => `${worker}|${date}|${type}`;

function explain({ type, rate, expected, applied, att, grace, basis }) {
  if (!att) return 'no attendance record for that day';
  if (applied === expected * 2n && expected > 0n) return 'deducted twice';
  if (type === 'late') {
    if (expected === 0n && att.late > 0) return 'late within the grace period';
    if (lateAmount(rate.rate, att.late) === applied) return 'grace period not applied';
    const other = basis === 'full' ? 'excess' : 'full';
    if (lateAmount(rate.rate, deductibleMinutes(att.late, grace, other)) === applied) return `late basis "${other}" used`;
  } else if (expected === 0n) {
    return 'no unpaid leave recorded for that day';
  }
  return 'not explained by the configured rules';
}

export function checkDeductions({ attendance, rates, applied, graceMinutes, lateBasis }) {
  if (graceMinutes === undefined || graceMinutes === null || graceMinutes === '') {
    throw new Error('graceMinutes is required: the grace period has no default');
  }
  const grace = Number(graceMinutes);
  if (!Number.isInteger(grace) || grace < 0) throw new Error('graceMinutes must be a whole number of minutes, 0 or more');
  if (!BASES.includes(lateBasis)) throw new Error(`lateBasis is required and must be one of ${BASES.join(', ')}`);

  const rateOf = new Map(rates.map((r) => [r.worker_id, { rate: toMinor(r.hourly_rate), dayHours: toMinor(r.daily_hours) }]));
  const att = new Map();
  const expected = new Map();
  for (const a of attendance) {
    const rate = rateOf.get(a.worker_id);
    if (!rate) throw new Error(`worker ${a.worker_id} on ${a.date} has no row in rates.csv`);
    if (a.status === 'unpaid_leave') {
      att.set(keyOf(a.worker_id, a.date, 'unpaid_leave'), { late: 0 });
      expected.set(keyOf(a.worker_id, a.date, 'unpaid_leave'), mulRound(rate.rate, rate.dayHours));
    } else if (a.status === 'present') {
      const late = lateMinutes(a.scheduled_start, a.actual_start, `${a.worker_id} ${a.date}`);
      att.set(keyOf(a.worker_id, a.date, 'late'), { late });
      const minutes = deductibleMinutes(late, grace, lateBasis);
      if (minutes > 0) expected.set(keyOf(a.worker_id, a.date, 'late'), lateAmount(rate.rate, minutes));
    } else {
      throw new Error(`${a.worker_id} ${a.date}: status "${a.status}" is not present or unpaid_leave`);
    }
  }

  const got = new Map();
  for (const d of applied) {
    if (!TYPES.includes(d.deduction_type)) {
      throw new Error(`${d.worker_id} ${d.date}: deduction_type "${d.deduction_type}" is not late or unpaid_leave`);
    }
    const k = keyOf(d.worker_id, d.date, d.deduction_type);
    got.set(k, (got.get(k) || 0n) + toMinor(d.amount));
  }

  const rows = [];
  for (const k of [...new Set([...expected.keys(), ...got.keys()])].sort()) {
    const [worker, date, type] = k.split('|');
    const want = expected.get(k) ?? 0n;
    const have = got.get(k) ?? 0n;
    const a = att.get(k);
    const row = {
      worker_id: worker, date, deduction_type: type, late_minutes: type === 'late' && a ? String(a.late) : '',
      expected: fromMinor(want), applied: fromMinor(have), difference: fromMinor(have - want), status: 'OK', cause: '',
    };
    if (have !== want) {
      row.status = !got.has(k) ? 'MISSING_DEDUCTION' : !expected.has(k) ? 'UNEXPECTED_DEDUCTION' : 'AMOUNT_DIFFERS';
      row.cause = got.has(k) ? explain({ type, rate: rateOf.get(worker), expected: want, applied: have, att: a, grace, basis: lateBasis }) : '';
    }
    rows.push(row);
  }

  const byType = new Map(TYPES.map((t) => [t, { deduction_type: t, checked: 0, differences: 0, expected: 0n, applied: 0n }]));
  for (const r of rows) {
    const s = byType.get(r.deduction_type);
    s.checked += 1;
    if (r.status !== 'OK') s.differences += 1;
    s.expected += toMinor(r.expected);
    s.applied += toMinor(r.applied);
  }
  const summary = [...byType.values()].map((s) => ({
    deduction_type: s.deduction_type, checked: s.checked, differences: s.differences,
    expected_total: fromMinor(s.expected), applied_total: fromMinor(s.applied), net_difference: fromMinor(s.applied - s.expected),
  }));
  return { rows, summary };
}

const ROW_COLUMNS = ['worker_id', 'date', 'deduction_type', 'late_minutes', 'expected', 'applied', 'difference', 'status', 'cause'];
const SUMMARY_COLUMNS = ['deduction_type', 'checked', 'differences', 'expected_total', 'applied_total', 'net_difference'];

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
  const missing = ['attendance', 'rates', 'applied', 'grace-minutes', 'late-basis', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const read = (p) => parseCsv(readFileSync(p, 'utf8'));
  const { rows, summary } = checkDeductions({
    attendance: read(args.attendance),
    rates: read(args.rates),
    applied: read(args.applied),
    graceMinutes: args['grace-minutes'],
    lateBasis: args['late-basis'],
  });
  mkdirSync(args['out-dir'], { recursive: true });
  writeFileSync(join(args['out-dir'], 'deduction-check.csv'), toCsv(rows, ROW_COLUMNS));
  writeFileSync(join(args['out-dir'], 'deduction-summary.csv'), toCsv(summary, SUMMARY_COLUMNS));
  console.log(`${rows.length} deductions checked; ${rows.filter((r) => r.status !== 'OK').length} differ.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`deduction-check: ${err.message}`);
    process.exit(2);
  }
}

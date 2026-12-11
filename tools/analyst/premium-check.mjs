/**
 * SP-277 — Public holiday and weekend premium pay verified shift by shift.
 *
 * Classifies each shift as a public holiday, weekend or weekday shift, works out the pay
 * the premium multiplier gives, and compares it with the amount paid. Underpaid and
 * overpaid shifts are listed with the total value of each. Read-only; it takes CSV
 * extracts and writes CSV.
 *
 * The shift pay extract and the holiday calendar are not in the repository, so both are
 * inputs. The multipliers are required: --weekend-multiplier and --holiday-multiplier
 * have no defaults, because assuming one would make every shift look right or wrong.
 *
 * Inputs (UTF-8 CSV, header row; dates YYYY-MM-DD; money, hours and multipliers at most 2 places):
 *   shifts.csv    shift_id, worker_id, date, hours, base_rate, amount_paid
 *   holidays.csv  date
 *
 * Definitions:
 *   premium day  HOLIDAY if the date is in holidays.csv, otherwise WEEKEND for a Saturday or
 *                Sunday, otherwise WEEKDAY. A holiday that falls on a weekend takes the holiday
 *                multiplier only; the two are never multiplied together.
 *   expected     base_rate x hours x the multiplier for the premium day, to the minor unit, half up.
 *   difference   amount_paid - expected. Negative is underpaid.
 *   tolerance    --tolerance (default 0.00) is the difference still treated as correct.
 *
 * Usage:
 *   node tools/analyst/premium-check.mjs --shifts shifts.csv --holidays holidays.csv \
 *     --weekend-multiplier 1.5 --holiday-multiplier 2 --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function checkDate(value, label) {
  if (!DATE_RE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    throw new Error(`${label} "${value}" is not a date as YYYY-MM-DD`);
  }
}

const isWeekend = (date) => {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return dow === 0 || dow === 6;
};

// A public holiday is tested first, so one on a weekend takes the holiday multiplier only.
export function premiumDay(date, holidays) {
  if (holidays.has(date)) return 'HOLIDAY';
  return isWeekend(date) ? 'WEEKEND' : 'WEEKDAY';
}

// A multiplier is held in hundredths; it must be at least 1.00 so a premium never reduces pay.
export function parseMultiplier(value, name) {
  if (value === undefined || value === null || value === '') {
    throw new Error(`${name} is required: the multiplier has no default`);
  }
  const m = toMinor(value);
  if (m < 100n) throw new Error(`${name} "${value}" is below 1.00`);
  return m;
}

// rate (minor) x hours (hundredths) x multiplier (hundredths), back to minor units, half up.
export const expectedPay = (rate, hours, multiplier) => (rate * hours * multiplier + 5000n) / 10000n;

export function checkPremiums({ shifts, holidays, weekendMultiplier, holidayMultiplier, tolerance = '0.00' }) {
  const weekend = parseMultiplier(weekendMultiplier, 'weekendMultiplier');
  const holiday = parseMultiplier(holidayMultiplier, 'holidayMultiplier');
  const tol = toMinor(tolerance);
  if (tol < 0n) throw new Error('tolerance must not be negative');
  const holidaySet = new Set(holidays.map((h) => {
    checkDate(h.date, 'holiday date');
    return h.date;
  }));
  const multiplierOf = { WEEKDAY: 100n, WEEKEND: weekend, HOLIDAY: holiday };

  const rows = shifts.map((s) => {
    checkDate(s.date, `shift ${s.shift_id} date`);
    const day = premiumDay(s.date, holidaySet);
    const rate = toMinor(s.base_rate);
    const hours = toMinor(s.hours);
    const paid = toMinor(s.amount_paid);
    const expected = expectedPay(rate, hours, multiplierOf[day]);
    const diff = paid - expected;
    const within = diff <= tol && diff >= -tol;
    return {
      shift_id: s.shift_id,
      worker_id: s.worker_id,
      date: s.date,
      premium_day: day,
      hours: fromMinor(hours),
      base_rate: fromMinor(rate),
      multiplier: fromMinor(multiplierOf[day]),
      expected_pay: fromMinor(expected),
      amount_paid: fromMinor(paid),
      difference: fromMinor(diff),
      status: within ? 'OK' : diff < 0n ? 'UNDERPAID' : 'OVERPAID',
    };
  });

  const byDay = new Map(['HOLIDAY', 'WEEKEND', 'WEEKDAY'].map((d) => [d, {
    premium_day: d, shifts: 0, ok: 0, underpaid: 0, overpaid: 0, underpaid_value: 0n, overpaid_value: 0n,
  }]));
  const all = { premium_day: 'ALL', shifts: 0, ok: 0, underpaid: 0, overpaid: 0, underpaid_value: 0n, overpaid_value: 0n };
  for (const r of rows) {
    const diff = toMinor(r.difference);
    for (const s of [byDay.get(r.premium_day), all]) {
      s.shifts += 1;
      if (r.status === 'OK') s.ok += 1;
      else if (r.status === 'UNDERPAID') { s.underpaid += 1; s.underpaid_value -= diff; }
      else { s.overpaid += 1; s.overpaid_value += diff; }
    }
  }
  const summary = [...byDay.values(), all].map((s) => ({
    ...s, underpaid_value: fromMinor(s.underpaid_value), overpaid_value: fromMinor(s.overpaid_value),
  }));
  return { rows, summary };
}

const ROW_COLUMNS = [
  'shift_id', 'worker_id', 'date', 'premium_day', 'hours', 'base_rate', 'multiplier', 'expected_pay',
  'amount_paid', 'difference', 'status',
];
const SUMMARY_COLUMNS = ['premium_day', 'shifts', 'ok', 'underpaid', 'overpaid', 'underpaid_value', 'overpaid_value'];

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
  const missing = ['shifts', 'holidays', 'weekend-multiplier', 'holiday-multiplier', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const read = (p) => parseCsv(readFileSync(p, 'utf8'));
  const { rows, summary } = checkPremiums({
    shifts: read(args.shifts),
    holidays: read(args.holidays),
    weekendMultiplier: args['weekend-multiplier'],
    holidayMultiplier: args['holiday-multiplier'],
    tolerance: args.tolerance,
  });
  mkdirSync(args['out-dir'], { recursive: true });
  writeFileSync(join(args['out-dir'], 'premium-check.csv'), toCsv(rows, ROW_COLUMNS));
  writeFileSync(join(args['out-dir'], 'premium-summary.csv'), toCsv(summary, SUMMARY_COLUMNS));
  const all = summary[summary.length - 1];
  console.log(`${all.shifts} shifts checked; ${all.underpaid} underpaid (${all.underpaid_value}), ${all.overpaid} overpaid (${all.overpaid_value}).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`premium-check: ${err.message}`);
    process.exit(2);
  }
}

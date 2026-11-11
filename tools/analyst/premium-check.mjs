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

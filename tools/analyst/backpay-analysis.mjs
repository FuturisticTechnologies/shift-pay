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

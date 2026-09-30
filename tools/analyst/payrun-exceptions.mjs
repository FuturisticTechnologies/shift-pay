/**
 * SP-276 — Pay run exceptions: workers paid zero hours or well above their scheduled hours.
 *
 * For each pay run, lists the workers paid nothing although they were scheduled, and the
 * workers paid well above their schedule. Each is checked against the approved timesheet and
 * approved leave for the run and judged GENUINE (the records support what was paid) or
 * DATA_ERROR (they do not). Read-only; it takes CSV extracts and writes CSV.
 *
 * The pay run, schedule, timesheet and leave extracts are not in the repository, so all are
 * inputs. --above-hours is required: how far above the schedule counts as "well above" has
 * no default.
 *
 * Inputs (UTF-8 CSV, header row; hours are decimals, at most 2 places):
 *   pay-runs.csv    run_id, worker_id, paid_hours
 *   schedule.csv    run_id, worker_id, scheduled_hours
 *   timesheets.csv  run_id, worker_id, timesheet_hours, status
 *   leave.csv       run_id, worker_id, status          (optional)
 *   Only rows with status approved are used from timesheets.csv and leave.csv.
 *
 * Definitions:
 *   ZERO_PAID       scheduled hours above zero and paid hours zero. A scheduled worker with no
 *                   pay run row is treated as paid zero.
 *   ABOVE_EXPECTED  paid hours exceed scheduled hours by more than --above-hours. A worker paid
 *                   but not scheduled has scheduled hours of zero.
 *   GENUINE         zero pay with approved leave or an approved timesheet of zero hours; or pay
 *                   above schedule that the approved timesheet covers.
 *   DATA_ERROR      anything else, with the reason.
 *
 * Usage:
 *   node tools/analyst/payrun-exceptions.mjs --pay-runs pay-runs.csv --schedule schedule.csv \
 *     --timesheets timesheets.csv --leave leave.csv --above-hours 4 --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';

/**
 * SP-283 — Scheduled hours against the hours worked and paid, by worker and site.
 *
 * Compares scheduled hours with worked and paid hours for each worker and site, reports the
 * average and largest weekly variance, and says whether over-scheduling or under-scheduling is
 * the main source of the gap. Read-only; it takes a CSV extract and writes CSV.
 *
 * The weekly hours are not held in the repository in this form, so they are an input.
 * (hours-vs-roster.mjs, SP-161, compares logged hours with the roster by manager and flags
 * weeks above a threshold. This report is about the size and direction of the gap, and adds
 * the hours paid.)
 *
 * Input (UTF-8 CSV, header row; dates YYYY-MM-DD; hours are decimals, at most 2 places):
 *   weekly-hours.csv  worker_id, site, week_start, scheduled_hours, worked_hours, paid_hours
 *                     One row per worker, site and week. A repeat stops the run.
 *
 * Definitions:
 *   variance         worked - scheduled for a week. Positive means the worker worked more than
 *                    they were scheduled: the schedule was too short (under-scheduled).
 *                    Negative means they were scheduled for more than they worked (over-scheduled).
 *   average variance the mean weekly variance over the weeks, two places, half away from zero.
 *   largest variance the week with the greatest variance in size, either way; the earlier week
 *                    wins a tie. Its sign is kept.
 *   paid - worked    what was paid beyond the hours worked; negative means hours worked but not paid.
 *   main source      UNDER_SCHEDULING when the hours worked beyond schedule exceed the hours
 *                    scheduled beyond what was worked, OVER_SCHEDULING when the reverse, otherwise BALANCED.
 *
 * Usage:
 *   node tools/analyst/scheduled-vs-worked.mjs --weekly-hours weekly-hours.csv --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

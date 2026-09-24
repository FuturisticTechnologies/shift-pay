/**
 * SP-270 — Exported hours checked against the rounding and unpaid break rules.
 *
 * Each timesheet is run through the rule it is configured with and the paid hours
 * are compared with the hours in the export. A hand-calculated value can be
 * supplied per timesheet; the export is then checked against that, and the hand
 * value is checked against the rule. Read-only; it takes CSV extracts and writes CSV.
 *
 * The rule configuration and the export are not in the repository, so both are inputs.
 *
 * Inputs (UTF-8 CSV, header row; times HH:MM, 24 hour; hours are decimals, at most 2 places):
 *   rules.csv       rule_id, rounding_mode, rounding_minutes, break_after_minutes, break_minutes
 *                   rounding_mode is none, nearest, up or down. Leave break_after_minutes blank
 *                   for a rule with no unpaid break.
 *   timesheets.csv  timesheet_id, date, rule_id, start, end, hand_hours
 *                   hand_hours is optional. A shift that ends at or before its start runs past midnight.
 *   exported.csv    timesheet_id, exported_hours
 *
 * Definitions:
 *   span        minutes from start to end.
 *   break       break_minutes are deducted when the span is longer than break_after_minutes.
 *   paid        (span - break) rounded to the rounding increment, then converted to hours
 *               at two places, half up. Rounding is applied after the break, never before.
 *   difference  exported - expected, where expected is the hand value when there is one.
 *
 * Usage:
 *   node tools/analyst/rounding-break-check.mjs --rules rules.csv \
 *     --timesheets timesheets.csv --exported exported.csv --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';

const MODES = ['none', 'nearest', 'up', 'down'];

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

const CLOCK_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function clockMinutes(value, label) {
  const m = CLOCK_RE.exec(String(value ?? '').trim());
  if (!m) throw new Error(`${label} "${value}" is not a time as HH:MM`);
  return Number(m[1]) * 60 + Number(m[2]);
}

// A shift that ends at or before its start runs past midnight.
export function spanMinutes(start, end, label) {
  const s = clockMinutes(start, `${label} start`);
  const e = clockMinutes(end, `${label} end`);
  return e > s ? e - s : e + 1440 - s;
}

export function parseRule(row) {
  const mode = row.rounding_mode || 'none';
  if (!MODES.includes(mode)) {
    throw new Error(`rule ${row.rule_id}: rounding_mode "${mode}" is not one of ${MODES.join(', ')}`);
  }
  const whole = (v, name) => {
    if (v === '' || v === undefined) return 0;
    if (!/^\d+$/.test(v)) throw new Error(`rule ${row.rule_id}: ${name} "${v}" is not a whole number of minutes`);
    return Number(v);
  };
  const rule = {
    id: row.rule_id,
    mode,
    increment: whole(row.rounding_minutes, 'rounding_minutes'),
    breakAfter: row.break_after_minutes === '' ? null : whole(row.break_after_minutes, 'break_after_minutes'),
    breakMinutes: whole(row.break_minutes, 'break_minutes'),
  };
  if (mode !== 'none' && rule.increment === 0) {
    throw new Error(`rule ${row.rule_id}: rounding_minutes is required for ${mode}`);
  }
  return rule;
}

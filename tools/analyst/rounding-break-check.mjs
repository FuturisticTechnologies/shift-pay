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

export function roundMinutes(minutes, rule) {
  if (rule.mode === 'none') return minutes;
  const q = minutes / rule.increment;
  const n = rule.mode === 'up' ? Math.ceil(q) : rule.mode === 'down' ? Math.floor(q) : Math.floor(q + 0.5);
  return n * rule.increment;
}

export function breakMinutes(span, rule) {
  return rule.breakAfter !== null && span >= rule.breakAfter ? rule.breakMinutes : 0;
}

// `rounding` and `breaks` switch a rule off so a difference can be traced to it.
export function paidMinutes(span, rule, { rounding = true, breaks = true } = {}) {
  const afterBreak = Math.max(0, span - (breaks ? breakMinutes(span, rule) : 0));
  return rounding ? roundMinutes(afterBreak, rule) : afterBreak;
}

// Hundredths of an hour, half up.
export const toHundredths = (minutes) => BigInt(Math.floor((minutes * 100 + 30) / 60));

export function explain(span, rule, exported) {
  const variants = [
    ['rounding not applied', { rounding: false }],
    ['unpaid break not deducted', { breaks: false }],
    ['rounding and unpaid break not applied', { rounding: false, breaks: false }],
  ];
  for (const [cause, opts] of variants) {
    if (toHundredths(paidMinutes(span, rule, opts)) === exported) return cause;
  }
  return 'not explained by the configured rules';
}

export function checkTimesheets({ rules, timesheets, exported }) {
  const ruleById = new Map(rules.map((r) => [r.rule_id, parseRule(r)]));
  const exportedById = new Map(exported.map((e) => [e.timesheet_id, toMinor(e.exported_hours)]));
  const rows = [];
  const seen = new Set();
  for (const t of timesheets) {
    const rule = ruleById.get(t.rule_id);
    if (!rule) throw new Error(`timesheet ${t.timesheet_id}: rule "${t.rule_id}" is not in rules.csv`);
    seen.add(t.timesheet_id);
    const span = spanMinutes(t.start, t.end, `timesheet ${t.timesheet_id}`);
    const calculated = toHundredths(paidMinutes(span, rule));
    const hand = t.hand_hours ? toMinor(t.hand_hours) : null;
    const expected = hand ?? calculated;
    const got = exportedById.get(t.timesheet_id);
    const row = {
      timesheet_id: t.timesheet_id,
      date: t.date,
      rule_id: t.rule_id,
      span_minutes: String(span),
      calculated_hours: fromMinor(calculated),
      hand_hours: hand === null ? '' : fromMinor(hand),
      exported_hours: got === undefined ? '' : fromMinor(got),
      difference: '',
      status: 'OK',
      cause: '',
    };
    if (got === undefined) {
      row.status = 'MISSING_EXPORT';
    } else if (got !== expected) {
      row.status = 'DIFFERENCE';
      row.difference = fromMinor(got - expected);
      row.cause = explain(span, rule, got);
    } else if (hand !== null && hand !== calculated) {
      row.status = 'HAND_CALC_DISAGREES';
      row.cause = `hand value ${fromMinor(hand)} differs from the ${rule.id} rule result ${fromMinor(calculated)}`;
    }
    rows.push(row);
  }
  for (const [id, hours] of exportedById) {
    if (seen.has(id)) continue;
    rows.push({
      timesheet_id: id, date: '', rule_id: '', span_minutes: '', calculated_hours: '', hand_hours: '',
      exported_hours: fromMinor(hours), difference: '', status: 'EXPORT_WITHOUT_TIMESHEET', cause: '',
    });
  }

  const byRule = new Map();
  for (const r of rows.filter((x) => x.rule_id)) {
    if (!byRule.has(r.rule_id)) byRule.set(r.rule_id, { rule_id: r.rule_id, timesheets: 0, not_ok: 0, net: 0n });
    const s = byRule.get(r.rule_id);
    s.timesheets += 1;
    if (r.status !== 'OK') s.not_ok += 1;
    if (r.difference) s.net += toMinor(r.difference);
  }
  const summary = [...byRule.values()]
    .sort((a, b) => a.rule_id.localeCompare(b.rule_id))
    .map((s) => ({ rule_id: s.rule_id, timesheets: s.timesheets, not_ok: s.not_ok, net_difference_hours: fromMinor(s.net) }));
  return { rows, summary };
}

const CHECK_COLUMNS = [
  'timesheet_id', 'date', 'rule_id', 'span_minutes', 'calculated_hours', 'hand_hours',
  'exported_hours', 'difference', 'status', 'cause',
];
const RULE_COLUMNS = ['rule_id', 'timesheets', 'not_ok', 'net_difference_hours'];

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
  const missing = ['rules', 'timesheets', 'exported', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const read = (p) => parseCsv(readFileSync(p, 'utf8'));
  const { rows, summary } = checkTimesheets({
    rules: read(args.rules),
    timesheets: read(args.timesheets),
    exported: read(args.exported),
  });
  mkdirSync(args['out-dir'], { recursive: true });
  writeFileSync(join(args['out-dir'], 'rounding-break-check.csv'), toCsv(rows, CHECK_COLUMNS));
  writeFileSync(join(args['out-dir'], 'rounding-break-by-rule.csv'), toCsv(summary, RULE_COLUMNS));
  const notOk = rows.filter((r) => r.status !== 'OK').length;
  console.log(`${rows.length} timesheets checked; ${notOk} not OK.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`rounding-break-check: ${err.message}`);
    process.exit(2);
  }
}

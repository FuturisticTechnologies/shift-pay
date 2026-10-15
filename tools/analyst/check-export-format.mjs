/**
 * SP-163 — Check an export file is formatted as its configuration says.
 *
 * Run the export once per configured currency and locale, then check each file
 * here: every amount must match the configured decimal and grouping style,
 * every date must match the configured date format and be a real date, and
 * the currency column must carry the configured code.
 *
 * The export writer (SP-130) is not built yet, so this checks files against the
 * configuration they claim to follow. Read-only.
 *
 * Config (JSON file, one object per configured currency and locale):
 *   {
 *     "name": "INR, en-IN",
 *     "currency": "INR",
 *     "decimalSeparator": ".",
 *     "groupSeparator": ",",
 *     "grouping": "indian" | "western" | "none",
 *     "decimals": 2,
 *     "dateFormat": "YYYY-MM-DD" | "DD/MM/YYYY" | "DD-MM-YYYY" | "MM/DD/YYYY",
 *     "amountColumns": ["rate", "shift_subtotal", "total_monthly_pay"],
 *     "dateColumns": ["approval_date"],
 *     "currencyColumn": "currency"
 *   }
 *
 * Usage:
 *   node tools/analyst/check-export-format.mjs --config config.json --file payroll.csv
 */

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseCsv } from './unlogged-days.mjs';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Regex source for an amount under the configuration. */
export function amountPattern(cfg) {
  const d = escapeRe(cfg.decimalSeparator || '.');
  const g = cfg.groupSeparator ? escapeRe(cfg.groupSeparator) : '';
  let int;
  if (!g || cfg.grouping === 'none') {
    int = '\\d+';
  } else if (cfg.grouping === 'indian') {
    int = `(?:\\d{1,2}(?:${g}\\d{2})*${g}\\d{3}|\\d{1,3})`;
  } else {
    int = `\\d{1,3}(?:${g}\\d{3})*`;
  }
  const dec = cfg.decimals > 0 ? `(?:${d}\\d{${cfg.decimals}})` : '';
  return `-?${int}${dec}`;
}

const DATE_SHAPES = {
  'YYYY-MM-DD': { re: /^(\d{4})-(\d{2})-(\d{2})$/, order: ['y', 'm', 'd'] },
  'DD/MM/YYYY': { re: /^(\d{2})\/(\d{2})\/(\d{4})$/, order: ['d', 'm', 'y'] },
  'DD-MM-YYYY': { re: /^(\d{2})-(\d{2})-(\d{4})$/, order: ['d', 'm', 'y'] },
  'MM/DD/YYYY': { re: /^(\d{2})\/(\d{2})\/(\d{4})$/, order: ['m', 'd', 'y'] },
};

export function dateProblem(value, format) {
  const shape = DATE_SHAPES[format];
  if (!shape) return `unknown configured date format "${format}"`;
  const m = shape.re.exec(value);
  if (!m) return `does not match ${format}`;
  const part = Object.fromEntries(shape.order.map((k, i) => [k, Number(m[i + 1])]));
  const check = new Date(Date.UTC(part.y, part.m - 1, part.d));
  if (check.getUTCMonth() !== part.m - 1 || check.getUTCDate() !== part.d) return 'is not a real calendar date';
  return null;
}

/** rows: parsed CSV objects. Returns the list of violations (empty when the file conforms). */
export function checkExport(rows, cfg) {
  const amountRe = new RegExp(`^${amountPattern(cfg)}$`);
  const violations = [];
  const flag = (i, column, value, problem) => violations.push({ row: i + 1, column, value, problem });

  rows.forEach((r, i) => {
    if (cfg.currencyColumn && r[cfg.currencyColumn] !== undefined && r[cfg.currencyColumn] !== cfg.currency) {
      flag(i, cfg.currencyColumn, r[cfg.currencyColumn], `expected currency ${cfg.currency}`);
    }
    for (const col of cfg.amountColumns || []) {
      const v = r[col];
      if (v === undefined || v === '') continue;
      if (!amountRe.test(v)) flag(i, col, v, `not a ${cfg.decimals}-place amount in ${cfg.grouping} grouping with "${cfg.decimalSeparator}" as decimal point`);
    }
    for (const col of cfg.dateColumns || []) {
      const v = r[col];
      if (v === undefined || v === '') continue;
      const problem = dateProblem(v, cfg.dateFormat);
      if (problem) flag(i, col, v, problem);
    }
  });
  return violations;
}

function main(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) args[argv[i].replace(/^--/, '')] = argv[i + 1];
  if (!args.config || !args.file) throw new Error('usage: --config <json> --file <csv>');
  const cfg = JSON.parse(readFileSync(args.config, 'utf8'));
  const violations = checkExport(parseCsv(readFileSync(args.file, 'utf8')), cfg);
  for (const v of violations) console.log(`row ${v.row} ${v.column}="${v.value}": ${v.problem}`);
  console.log(`${cfg.name || cfg.currency}: ${violations.length === 0 ? 'conforms' : `${violations.length} violation(s)`}`);
  if (violations.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`check-export-format: ${err.message}`);
    process.exit(2);
  }
}

/**
 * SP-279 — Worker onboarding data: completeness and error rate by field and month.
 *
 * Checks each new worker record for missing or invalid fields, reports the completeness
 * rate by field and by onboarding month, and ranks the fields that caused payment delays.
 * Read-only; it takes CSV extracts and writes CSV.
 *
 * The worker extract is not in the repository, so it is an input, and so is the rule for
 * what a valid value looks like. --rules is required: a format assumed for tax codes or
 * bank details would mark good records bad.
 *
 * Inputs:
 *   workers.csv  (UTF-8 CSV, header row) worker_id, onboarded_month, then one column per checked field.
 *                onboarded_month is YYYY-MM.
 *   rules.json   { "fields": { "<column>": { "pattern": "<regular expression>" }, ... } }
 *                A field may instead carry { "positive_amount": true } for a pay rate.
 *                Every column named under "fields" is checked.
 *   delays.csv   (optional) worker_id, field, days_delayed
 *                the field that held up the worker's first payment, and for how long.
 *
 * Definitions:
 *   MISSING   the value is blank or a placeholder such as N/A, TBC or null.
 *   INVALID   the value is present but does not match the field's rule.
 *   complete  neither missing nor invalid.
 *   completeness  complete records as a percentage of the workers onboarded, two places, half up.
 *
 * Values are never written to the output: bank details and tax codes are personal data, so
 * the error list names the worker, field and problem only.
 *
 * Usage:
 *   node tools/analyst/onboarding-quality.mjs --workers workers.csv --rules rules.json \
 *     --delays delays.csv --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

// A blank or a placeholder is missing: a worker with "N/A" as a tax code has no tax code.
const PLACEHOLDERS = new Set(['n/a', 'na', 'null', 'none', 'tbc', 'tba', 'unknown', '-', '?']);
const isMissing = (value) => value === '' || PLACEHOLDERS.has(value.toLowerCase());

export function loadRules(json) {
  const fields = json && json.fields;
  if (!fields || typeof fields !== 'object' || Object.keys(fields).length === 0) {
    throw new Error('rules.json must have a "fields" object naming at least one field');
  }
  const rules = new Map();
  for (const [name, spec] of Object.entries(fields)) {
    if (spec.pattern !== undefined) {
      try {
        rules.set(name, { name, pattern: new RegExp(spec.pattern) });
      } catch {
        throw new Error(`rule for ${name}: "${spec.pattern}" is not a valid regular expression`);
      }
    } else if (spec.positive_amount === true) {
      rules.set(name, { name, positiveAmount: true });
    } else {
      throw new Error(`rule for ${name} needs a "pattern" or "positive_amount": true`);
    }
  }
  return rules;
}

export function checkValue(value, rule) {
  if (isMissing(value)) return 'MISSING';
  if (rule.positiveAmount) {
    try {
      return toMinor(value) > 0n ? 'OK' : 'INVALID';
    } catch {
      return 'INVALID';
    }
  }
  return rule.pattern.test(value) ? 'OK' : 'INVALID';
}

// Percentage to two places, half up, as text.
const pct = (n, d) => fromMinor(BigInt(Math.floor((n * 20000 + d) / (2 * d))));

export function buildOnboardingReport({ workers, rules, delays = [] }) {
  const fields = [...rules.keys()];
  const errors = [];
  const cells = new Map(); // `${month}|${field}` -> { workers, missing, invalid }
  const cell = (month, field) => {
    const k = `${month}|${field}`;
    if (!cells.has(k)) cells.set(k, { month, field, workers: 0, missing: 0, invalid: 0 });
    return cells.get(k);
  };

  const flagged = new Set(); // `${worker}|${field}` with a problem
  for (const w of workers) {
    if (!MONTH_RE.test(w.onboarded_month)) {
      throw new Error(`worker ${w.worker_id}: onboarded_month "${w.onboarded_month}" is not YYYY-MM`);
    }
    for (const field of fields) {
      if (!(field in w)) throw new Error(`workers.csv has no column "${field}", which rules.json checks`);
      const result = checkValue(w[field], rules.get(field));
      for (const c of [cell(w.onboarded_month, field), cell('ALL', field)]) {
        c.workers += 1;
        if (result === 'MISSING') c.missing += 1;
        if (result === 'INVALID') c.invalid += 1;
      }
      if (result !== 'OK') {
        errors.push({ worker_id: w.worker_id, onboarded_month: w.onboarded_month, field, problem: result });
        flagged.add(`${w.worker_id}|${field}`);
      }
    }
  }

  const completeness = [...cells.values()]
    .sort((a, b) => (a.month === 'ALL') - (b.month === 'ALL') || a.month.localeCompare(b.month) || fields.indexOf(a.field) - fields.indexOf(b.field))
    .map((c) => {
      const complete = c.workers - c.missing - c.invalid;
      return { month: c.month, field: c.field, workers: c.workers, missing: c.missing, invalid: c.invalid, complete, completeness_pct: pct(complete, c.workers) };
    });
  errors.sort((a, b) => a.onboarded_month.localeCompare(b.onboarded_month) || a.worker_id.localeCompare(b.worker_id) || fields.indexOf(a.field) - fields.indexOf(b.field));

  const byField = new Map();
  for (const d of delays) {
    if (!rules.has(d.field)) throw new Error(`delay for worker ${d.worker_id}: "${d.field}" is not a checked field`);
    if (!/^\d+$/.test(d.days_delayed)) throw new Error(`delay for worker ${d.worker_id}: days_delayed "${d.days_delayed}" is not a whole number`);
    if (!byField.has(d.field)) byField.set(d.field, { field: d.field, delayed_workers: new Set(), days: 0, with_data_problem: new Set() });
    const f = byField.get(d.field);
    f.delayed_workers.add(d.worker_id);
    f.days += Number(d.days_delayed);
    if (flagged.has(`${d.worker_id}|${d.field}`)) f.with_data_problem.add(d.worker_id);
  }
  const delayCauses = [...byField.values()]
    .map((f) => ({
      field: f.field, delayed_workers: f.delayed_workers.size, total_days_delayed: f.days,
      average_days: fromMinor(BigInt(Math.floor((f.days * 200 + f.delayed_workers.size) / (2 * f.delayed_workers.size)))),
      with_data_problem: f.with_data_problem.size,
    }))
    .sort((a, b) => b.delayed_workers - a.delayed_workers || b.total_days_delayed - a.total_days_delayed || a.field.localeCompare(b.field));
  return { completeness, errors, delayCauses };
}

const COMPLETENESS_COLUMNS = ['month', 'field', 'workers', 'missing', 'invalid', 'complete', 'completeness_pct'];
const ERROR_COLUMNS = ['worker_id', 'onboarded_month', 'field', 'problem'];
const DELAY_COLUMNS = ['field', 'delayed_workers', 'total_days_delayed', 'average_days', 'with_data_problem'];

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
  const missing = ['workers', 'rules', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const read = (p) => parseCsv(readFileSync(p, 'utf8'));
  const report = buildOnboardingReport({
    workers: read(args.workers),
    rules: loadRules(JSON.parse(readFileSync(args.rules, 'utf8'))),
    delays: args.delays && existsSync(args.delays) ? read(args.delays) : [],
  });
  mkdirSync(args['out-dir'], { recursive: true });
  const out = (name, rows, cols) => writeFileSync(join(args['out-dir'], name), toCsv(rows, cols));
  out('onboarding-completeness.csv', report.completeness, COMPLETENESS_COLUMNS);
  out('onboarding-errors.csv', report.errors, ERROR_COLUMNS);
  out('onboarding-delay-causes.csv', report.delayCauses, DELAY_COLUMNS);
  console.log(`${report.errors.length} field problems across the onboarded workers.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`onboarding-quality: ${err.message}`);
    process.exit(2);
  }
}

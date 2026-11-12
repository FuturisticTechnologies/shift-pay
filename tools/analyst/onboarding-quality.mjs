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

// v1: a field is missing only when it is blank.
const isMissing = (value) => value === '';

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

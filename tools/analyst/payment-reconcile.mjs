/**
 * SP-278 — Payment files matched line by line against the bank confirmations.
 *
 * Every line of each payment file is matched with the bank confirmation for the same pay
 * date and payment reference. Missing, failed and duplicated payments are reported, and
 * for each pay date the file total is compared with the confirmed total, with the
 * difference broken down into its causes. Read-only; it takes CSV extracts and writes CSV.
 *
 * The payment file and the bank confirmations are not in the repository, so both are inputs.
 *
 * Inputs (UTF-8 CSV, header row; dates YYYY-MM-DD; amounts are decimals, at most 2 places):
 *   payment-file.csv        pay_date, payment_ref, worker_id, amount
 *   bank-confirmations.csv  pay_date, payment_ref, status, amount
 *                           status is confirmed or failed.
 *
 * A payment is identified by pay_date and payment_ref together.
 *
 * Line statuses:
 *   MATCHED             one confirmation, same amount.
 *   AMOUNT_MISMATCH     one confirmation, different amount.
 *   FAILED              the bank reports the payment failed and nothing was confirmed.
 *   MISSING_AT_BANK     no bank record at all.
 *   DUPLICATE_AT_BANK   the bank confirmed the payment more than once.
 *   DUPLICATE_IN_FILE   the file lists the same payment again; the first line is the one matched.
 *   UNEXPECTED_AT_BANK  a bank record with no line in the file.
 *
 * Usage:
 *   node tools/analyst/payment-reconcile.mjs --payment-file payment-file.csv \
 *     --bank bank-confirmations.csv --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BANK_STATUSES = ['confirmed', 'failed'];

function checkRow(r, where, extra) {
  if (!DATE_RE.test(r.pay_date) || Number.isNaN(Date.parse(`${r.pay_date}T00:00:00Z`))) {
    throw new Error(`${where}: pay_date "${r.pay_date}" is not a date as YYYY-MM-DD`);
  }
  if (!r.payment_ref) throw new Error(`${where} on ${r.pay_date}: payment_ref is blank`);
  extra?.(r);
}

const sum = (xs) => xs.reduce((n, x) => n + x, 0n);

function newTotals(date) {
  return {
    pay_date: date, file_lines: 0, file_total: 0n, confirmed_total: 0n,
    missing_at_bank: 0n, failed: 0n, duplicate_in_file: 0n, duplicate_at_bank: 0n, unexpected_at_bank: 0n, amount_mismatch: 0n,
  };
}

function group(file, bank) {
  const entries = new Map();
  const entry = (r) => {
    const k = `${r.pay_date}|${r.payment_ref}`;
    if (!entries.has(k)) entries.set(k, { date: r.pay_date, ref: r.payment_ref, lines: [], bankRows: [] });
    return entries.get(k);
  };
  for (const r of file) {
    checkRow(r, `payment file line for ${r.payment_ref}`);
    entry(r).lines.push({ worker: r.worker_id, amount: toMinor(r.amount) });
  }
  for (const r of bank) {
    checkRow(r, `bank record for ${r.payment_ref}`, (x) => {
      if (!BANK_STATUSES.includes(x.status)) {
        throw new Error(`bank record for ${x.payment_ref}: status "${x.status}" is not confirmed or failed`);
      }
    });
    entry(r).bankRows.push({ status: r.status, amount: toMinor(r.amount) });
  }
  return [...entries.values()].sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));
}

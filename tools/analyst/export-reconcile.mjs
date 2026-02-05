/**
 * SP-158 — Export reconciliation against ledger totals for each pay period.
 *
 * For each pay period and currency:
 *   1. Compare the consolidated export total with the ledger total.
 *   2. Check that split exports add up to the consolidated total (SP-131).
 *   3. Report every difference with its cause. A repeated consolidated file
 *      (a double run for the same period) is the usual cause, so the duplicate
 *      copies are measured separately.
 *
 * Read-only. It takes CSV extracts and writes CSV.
 *
 * Inputs (UTF-8 CSV with a header row):
 *   export-files.csv  pay_period, file_name, kind, group, currency, total, row_count
 *                     kind: consolidated | split. group is blank for consolidated files.
 *                     total: decimal, at most 2 places, dot as the decimal point.
 *   ledger.csv        pay_period, currency, ledger_total, ledger_row_count
 *                     ledger_row_count is optional. The ledger source is not yet
 *                     defined; this is the agreed input shape until it is.
 *
 * Money is held as integer minor units (BigInt), so no float rounding can make
 * a correct period look wrong.
 *
 * Usage:
 *   node tools/analyst/export-reconcile.mjs --export-files export-files.csv \
 *     --ledger ledger.csv --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';

const MONEY_RE = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;

/** "1234.5" -> 123450n (minor units). Rejects anything that is not a plain decimal. */
export function toMinor(value) {
  const s = String(value ?? '').trim();
  const m = MONEY_RE.exec(s);
  if (!m) throw new Error(`amount "${s}" is not a decimal with at most 2 places`);
  const minor = BigInt(m[2]) * 100n + BigInt((m[3] || '').padEnd(2, '0'));
  return m[1] ? -minor : minor;
}

/** 123450n -> "1234.50". */
export function fromMinor(n) {
  const neg = n < 0n;
  const a = neg ? -n : n;
  return `${neg ? '-' : ''}${a / 100n}.${(a % 100n).toString().padStart(2, '0')}`;
}

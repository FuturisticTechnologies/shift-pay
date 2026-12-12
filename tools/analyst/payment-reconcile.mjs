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

export function reconcilePayments({ file, bank }) {
  const lines = [];
  const totals = new Map();
  const of = (date) => {
    if (!totals.has(date)) totals.set(date, newTotals(date));
    return totals.get(date);
  };

  for (const e of group(file, bank)) {
    const t = of(e.date);
    const confirmed = e.bankRows.filter((b) => b.status === 'confirmed').map((b) => b.amount);
    const failed = e.bankRows.filter((b) => b.status === 'failed');
    t.confirmed_total += sum(confirmed);
    const base = { pay_date: e.date, payment_ref: e.ref };

    if (e.lines.length === 0) {
      for (const b of e.bankRows) {
        lines.push({ ...base, worker_id: '', file_amount: '', bank_amount: fromMinor(b.amount), bank_confirmations: b.status === 'confirmed' ? 1 : 0, status: 'UNEXPECTED_AT_BANK' });
      }
      t.unexpected_at_bank += sum(confirmed);
      continue;
    }

    e.lines.forEach((l, i) => {
      t.file_lines += 1;
      t.file_total += l.amount;
      const row = { ...base, worker_id: l.worker, file_amount: fromMinor(l.amount), bank_amount: '', bank_confirmations: confirmed.length, status: '' };
      if (i > 0) {
        row.status = 'DUPLICATE_IN_FILE';
        t.duplicate_in_file -= l.amount;
      } else if (confirmed.length === 0) {
        row.status = failed.length ? 'FAILED' : 'MISSING_AT_BANK';
        if (failed.length) t.failed -= l.amount;
        else t.missing_at_bank -= l.amount;
      } else {
        row.bank_amount = fromMinor(sum(confirmed));
        t.amount_mismatch += confirmed[0] - l.amount;
        if (confirmed.length > 1) {
          row.status = 'DUPLICATE_AT_BANK';
          t.duplicate_at_bank += sum(confirmed) - confirmed[0];
        } else {
          row.status = confirmed[0] === l.amount ? 'MATCHED' : 'AMOUNT_MISMATCH';
        }
      }
      lines.push(row);
    });
  }

  const dates = [...totals.values()].sort((a, b) => a.pay_date.localeCompare(b.pay_date));
  const all = newTotals('ALL');
  for (const t of dates) for (const k of Object.keys(all)) if (k !== 'pay_date') all[k] += t[k];
  const summary = [...dates, all].map((t) => {
    const difference = t.confirmed_total - t.file_total;
    const explained = t.missing_at_bank + t.failed + t.duplicate_in_file + t.duplicate_at_bank + t.unexpected_at_bank + t.amount_mismatch;
    const out = { pay_date: t.pay_date, file_lines: t.file_lines };
    for (const k of ['file_total', 'confirmed_total']) out[k] = fromMinor(t[k]);
    out.difference = fromMinor(difference);
    for (const k of ['missing_at_bank', 'failed', 'duplicate_in_file', 'duplicate_at_bank', 'unexpected_at_bank', 'amount_mismatch']) out[k] = fromMinor(t[k]);
    out.unexplained = fromMinor(difference - explained);
    out.totals_equal = difference === 0n ? 'Y' : 'N';
    return out;
  });
  return { lines, summary };
}

const LINE_COLUMNS = ['pay_date', 'payment_ref', 'worker_id', 'file_amount', 'bank_amount', 'bank_confirmations', 'status'];
const TOTAL_COLUMNS = [
  'pay_date', 'file_lines', 'file_total', 'confirmed_total', 'difference', 'missing_at_bank', 'failed',
  'duplicate_in_file', 'duplicate_at_bank', 'unexpected_at_bank', 'amount_mismatch', 'unexplained', 'totals_equal',
];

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
  const missing = ['payment-file', 'bank', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const read = (p) => parseCsv(readFileSync(p, 'utf8'));
  const { lines, summary } = reconcilePayments({ file: read(args['payment-file']), bank: read(args.bank) });
  mkdirSync(args['out-dir'], { recursive: true });
  writeFileSync(join(args['out-dir'], 'payment-lines.csv'), toCsv(lines, LINE_COLUMNS));
  writeFileSync(join(args['out-dir'], 'payment-totals.csv'), toCsv(summary, TOTAL_COLUMNS));
  const all = summary[summary.length - 1];
  console.log(`${lines.length} lines; file total ${all.file_total}, confirmed total ${all.confirmed_total}, unexplained ${all.unexplained}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`payment-reconcile: ${err.message}`);
    process.exit(2);
  }
}

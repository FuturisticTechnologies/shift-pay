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

const key = (period, currency) => `${period}|${currency}`;

function sum(rows, field) {
  return rows.reduce((acc, r) => acc + toMinor(r[field]), 0n);
}

function sumCount(rows) {
  return rows.reduce((acc, r) => acc + Number(r.row_count || 0), 0);
}

/**
 * Reconcile every pay period and currency present in either input.
 * Returns one row per key with the issues found, in plain words.
 */
export function buildReconciliation({ exportFiles, ledger = [] }) {
  for (const f of exportFiles) {
    if (!['consolidated', 'split'].includes(f.kind)) {
      throw new Error(`file "${f.file_name}" has kind "${f.kind}"; expected consolidated or split`);
    }
  }

  const groups = new Map();
  const bucket = (k) => {
    if (!groups.has(k)) groups.set(k, { files: [], ledger: null });
    return groups.get(k);
  };
  for (const f of exportFiles) bucket(key(f.pay_period, f.currency)).files.push(f);
  for (const l of ledger) bucket(key(l.pay_period, l.currency)).ledger = l;

  const rows = [];
  for (const [k, g] of [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const [pay_period, currency] = k.split('|');
    const consolidated = g.files
      .filter((f) => f.kind === 'consolidated')
      .sort((a, b) => (a.file_name < b.file_name ? -1 : 1));
    const splits = g.files.filter((f) => f.kind === 'split');

    const issues = [];
    const row = {
      pay_period,
      currency,
      consolidated_files: consolidated.length,
      ledger_total: g.ledger ? fromMinor(toMinor(g.ledger.ledger_total)) : '',
      export_total: '',
      difference: '',
      duplicate_extra: '',
      residual: '',
      split_files: splits.length,
      split_total: '',
      split_difference: '',
      status: '',
      cause: '',
    };

    if (consolidated.length === 0) {
      issues.push(['MISSING_EXPORT', 'no consolidated export file for this period']);
    } else {
      const exportTotal = sum(consolidated, 'total');
      const first = toMinor(consolidated[0].total);
      const duplicateExtra = exportTotal - first;
      row.export_total = fromMinor(exportTotal);
      row.duplicate_extra = fromMinor(duplicateExtra);

      if (consolidated.length > 1) {
        issues.push(['DOUBLE_COUNT', `${consolidated.length} consolidated files for this period; ` +
          `copies beyond the first total ${fromMinor(duplicateExtra)} (${consolidated.map((f) => f.file_name).join(', ')})`]);
      }

      if (g.ledger) {
        const ledgerTotal = toMinor(g.ledger.ledger_total);
        const difference = exportTotal - ledgerTotal;
        const residual = difference - duplicateExtra;
        row.difference = fromMinor(difference);
        row.residual = fromMinor(residual);
        if (residual !== 0n) {
          let cause = `after removing duplicate copies, export differs from ledger by ${fromMinor(residual)}`;
          const ledgerRows = g.ledger.ledger_row_count;
          if (ledgerRows !== undefined && ledgerRows !== '' && Number(ledgerRows) !== sumCount(consolidated)) {
            cause += `; row count export ${sumCount(consolidated)} vs ledger ${ledgerRows}`;
          }
          issues.push(['DIFFERENCE', cause]);
        }
      } else {
        issues.push(['MISSING_LEDGER', 'export exists but there is no ledger total for this period']);
      }

      if (splits.length > 0) {
        const splitTotal = sum(splits, 'total');
        row.split_total = fromMinor(splitTotal);
        const splitDiff = splitTotal - first;
        row.split_difference = fromMinor(splitDiff);
        if (splitDiff !== 0n) {
          issues.push(['SPLIT_MISMATCH', `split files total ${fromMinor(splitTotal)} but consolidated is ` +
            `${fromMinor(first)} (difference ${fromMinor(splitDiff)})`]);
        }
      }
    }

    row.status = issues.length === 0 ? 'OK' : issues[0][0];
    row.cause = issues.map(([, text]) => text).join('; ');
    rows.push(row);
  }
  return rows;
}

const COLUMNS = ['pay_period', 'currency', 'consolidated_files', 'ledger_total', 'export_total',
  'difference', 'duplicate_extra', 'residual', 'split_files', 'split_total', 'split_difference',
  'status', 'cause'];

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
  const missing = ['export-files', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const rows = buildReconciliation({
    exportFiles: parseCsv(readFileSync(args['export-files'], 'utf8')),
    ledger: args.ledger ? parseCsv(readFileSync(args.ledger, 'utf8')) : [],
  });
  mkdirSync(args['out-dir'], { recursive: true });
  writeFileSync(join(args['out-dir'], 'reconciliation.csv'), toCsv(rows, COLUMNS));
  const bad = rows.filter((r) => r.status !== 'OK').length;
  console.log(`Reconciled ${rows.length} pay period and currency combinations; ${bad} need attention.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`export-reconcile: ${err.message}`);
    process.exit(2);
  }
}

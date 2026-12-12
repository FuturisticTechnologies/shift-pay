/**
 * SP-160 — Export run audit log: who ran it, when, which file, how many rows.
 *
 * Lists each export run in time order and flags the runs an auditor needs to
 * look at:
 *   FAILED     the run did not succeed (its error text is carried through)
 *   RUN_TWICE  a second or later successful run for the same pay period
 *   NO_FILE    a successful run with no file name recorded
 *   ZERO_ROWS  a successful run that exported no rows
 *
 * Read-only. Keep the output with the source run log; the source is the record.
 *
 * Input (UTF-8 CSV, header row) — the fields BRD FR-X6 requires, plus who and when:
 *   export-runs.csv  run_id, run_at, run_by, pay_period, file_name, row_count, status, error, attached_record
 *     run_at       ISO 8601 date-time, e.g. 2026-11-03T09:15:00Z
 *     pay_period   YYYY-MM
 *     status       success | failed
 *     error, attached_record   optional
 *
 * Usage:
 *   node tools/analyst/export-run-audit.mjs --runs export-runs.csv --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';

const PERIOD_RE = /^\d{4}-\d{2}$/;
const COLUMNS = ['run_id', 'run_at', 'run_by', 'pay_period', 'file_name', 'row_count',
  'status', 'attached_record', 'flags', 'error'];

/** Returns the audit rows, oldest run first, each with its flags joined by "; ". */
export function buildAuditLog(runs) {
  const parsed = runs.map((r, i) => {
    const at = Date.parse(r.run_at);
    if (Number.isNaN(at)) throw new Error(`run ${r.run_id || i + 1}: run_at "${r.run_at}" is not a date-time`);
    if (!PERIOD_RE.test(r.pay_period || '')) throw new Error(`run ${r.run_id || i + 1}: pay_period "${r.pay_period}" is not YYYY-MM`);
    if (!['success', 'failed'].includes(r.status)) throw new Error(`run ${r.run_id || i + 1}: status "${r.status}" is not success or failed`);
    return { ...r, _at: at };
  });
  parsed.sort((a, b) => a._at - b._at || String(a.run_id).localeCompare(String(b.run_id)));

  const seenSuccess = new Set();
  return parsed.map((r) => {
    const flags = [];
    if (r.status === 'failed') {
      flags.push('FAILED');
    } else {
      if (seenSuccess.has(r.pay_period)) flags.push('RUN_TWICE');
      seenSuccess.add(r.pay_period);
      if (!r.file_name) flags.push('NO_FILE');
      if (Number(r.row_count) === 0) flags.push('ZERO_ROWS');
    }
    return {
      run_id: r.run_id,
      run_at: r.run_at,
      run_by: r.run_by,
      pay_period: r.pay_period,
      file_name: r.file_name || '',
      row_count: r.row_count,
      status: r.status,
      attached_record: r.attached_record || '',
      flags: flags.join('; '),
      error: r.error || '',
    };
  });
}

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
  const missing = ['runs', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const rows = buildAuditLog(parseCsv(readFileSync(args.runs, 'utf8')));
  mkdirSync(args['out-dir'], { recursive: true });
  writeFileSync(join(args['out-dir'], 'export-run-audit.csv'), toCsv(rows, COLUMNS));
  const flagged = rows.filter((r) => r.flags).length;
  console.log(`${rows.length} export runs; ${flagged} flagged for review.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`export-run-audit: ${err.message}`);
    process.exit(2);
  }
}

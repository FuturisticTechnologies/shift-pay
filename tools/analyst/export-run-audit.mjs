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

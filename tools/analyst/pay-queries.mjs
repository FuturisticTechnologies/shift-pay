/**
 * SP-284 — Pay queries by cause: volume, resolution time and what could be removed.
 *
 * Groups worker pay queries by cause, reports the volume and the resolution time of each
 * cause, and names the causes that a data or process fix could remove. Read-only; it takes
 * a CSV extract and writes CSV.
 *
 * The support ticket extract is not in the repository, so it is an input. The cause and the
 * kind of fix are recorded by whoever resolved the ticket; the tool does not infer either.
 *
 * Input (UTF-8 CSV, header row; dates YYYY-MM-DD):
 *   pay-queries.csv  ticket_id, opened_on, resolved_on, cause, fix_type
 *                    resolved_on is blank for a ticket still open.
 *                    fix_type is what would stop the query being raised again:
 *                      data     correct the data at source (a rate, bank details)
 *                      process  change how the work is done (chasing timesheets, run cut-offs)
 *                      worker   explain it to the worker (a payslip not understood)
 *                      none     nothing to remove (a genuine one-off)
 *
 * Definitions:
 *   resolution time  calendar days from opened_on to resolved_on, for resolved tickets only.
 *                    An open ticket has no resolution time and is not averaged as zero.
 *   removable        a ticket whose fix_type is data or process.
 *   top causes       the causes with the most removable tickets; the most resolution days
 *                    wins a tie. --top sets how many (default 3).
 *
 * Usage:
 *   node tools/analyst/pay-queries.mjs --queries pay-queries.csv --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { fromMinor } from './export-reconcile.mjs';
import { daysBetween } from './rate-change-audit.mjs';
import { averageOf } from './scheduled-vs-worked.mjs';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const FIX_TYPES = ['data', 'process', 'worker', 'none'];
const DEFAULT_TOP = 3;

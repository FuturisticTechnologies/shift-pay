/**
 * SP-159 — Timesheet completion report by manager before cut-off.
 *
 * For each manager, count the employees who still have unlogged working days
 * before the cut-off, show that count by week, and show the change since the
 * last reminder. Run it before each export date and share the managers.csv
 * output with the managers.
 *
 * Read-only. It takes CSV extracts and writes CSV; it never calls the instance.
 *
 * Inputs (UTF-8 CSV with a header row; dates are YYYY-MM-DD):
 *   employees.csv    user_id, employee_name, manager_id, manager_name, active
 *                    active: anything other than "false" counts as active.
 *                    manager_id blank -> reported under UNASSIGNED, never dropped.
 *   submissions.csv  user_id, date
 *                    one row per logged day (x_1995110_shift_0_u_shift_submission).
 *   holidays.csv     date
 *                    optional; weekday holidays are not working days.
 *   previous.csv     manager_id, employees_with_unlogged
 *                    optional; the managers.csv output of the last reminder run.
 *                    Without it the change columns are blank.
 *
 * Definitions (state these in the report, they are business decisions):
 *   working day      Monday to Friday, not in holidays.csv.
 *   unlogged day     a working day from period start to min(period end, cut-off)
 *                    with no submission row for that employee.
 *   week             ISO week, labelled by its Monday.
 *
 * Usage:
 *   node tools/analyst/unlogged-days.mjs --employees employees.csv \
 *     --submissions submissions.csv --holidays holidays.csv \
 *     --period-start 2026-11-01 --period-end 2026-11-30 --cut-off 2026-11-20 \
 *     [--previous previous.csv] --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DAY_MS = 86400000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UNASSIGNED = 'UNASSIGNED';

/** RFC 4180 CSV -> array of objects keyed by the header row. Handles quotes, CRLF and a BOM. */
export function parseCsv(text) {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      row.push(field); field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  const rawHeader = rows.shift() || [];
  const header = rawHeader.map((h) => h.trim());
  return rows
    .filter((r) => r.some((v) => v.trim() !== ''))
    .map((r) => Object.fromEntries(header.map((h, idx) => [h, (r[idx] ?? '').trim()])));
}

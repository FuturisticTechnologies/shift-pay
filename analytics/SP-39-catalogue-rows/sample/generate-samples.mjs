/**
 * Regenerates catalogue-after.csv and catalogue-rerun.csv by running the real
 * One Time Scripts/backfill-shift-type-semantics.js over catalogue-before.csv.
 *
 * dryRun is switched off in memory only; the script file is not changed. The
 * second run is the re-run check, so catalogue-rerun.csv should equal
 * catalogue-after.csv.
 *
 *   node analytics/SP-39-catalogue-rows/sample/generate-samples.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..');
const SCRIPT = path.join(ROOT, 'One Time Scripts', 'backfill-shift-type-semantics.js');
const BEFORE = path.join(HERE, 'catalogue-before.csv');
const TABLE = 'x_1995110_shift_0_shift_type';
const COLS = ['sys_id', 'name', 'active', 'oc_role', 'allow_weekday', 'allow_weekend_holiday', 'day_category', 'color_hex'];

function readCsv(file) {
  const [head, ...lines] = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const cols = head.split(',');
  return lines.map((line) => {
    const values = line.split(',');
    const row = {};
    cols.forEach((c, i) => { row[c] = values[i] ?? ''; });
    return row;
  });
}

function writeCsv(file, rows) {
  const lines = [COLS.join(',')].concat(rows.map((r) => COLS.map((c) => String(r[c] ?? '')).join(',')));
  fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8');
}

/** Runs the real script against an in-memory catalogue with live writes. */
function runLive(rows) {
  const tables = { [TABLE]: rows.map((r) => ({ ...r })) };
  const logs = [];
  const warnings = [];
  function GlideRecord(table) {
    let pos = -1;
    let current = null;
    let pending = {};
    this.isValidField = () => true;
    this.addQuery = () => {};
    this.query = () => { pos = -1; };
    this.next = () => {
      pending = {};
      current = tables[table][++pos] ?? null;
      return current !== null;
    };
    this.getValue = (f) => (current[f] == null ? null : String(current[f]));
    this.getUniqueValue = () => current.sys_id;
    this.setValue = (f, v) => { pending[f] = v; };
    this.update = () => {
      Object.assign(current, pending);
      pending = {};
      return current.sys_id;
    };
  }
  const gs = { info: (m) => logs.push(m), warn: (m) => warnings.push(m) };
  let text = fs.readFileSync(SCRIPT, 'utf8');
  if (text.split('dryRun: true').length !== 2) throw new Error('dryRun switch not found exactly once');
  text = text.replace('dryRun: true', 'dryRun: false');
  const sandbox = { GlideRecord, gs };
  vm.createContext(sandbox);
  vm.runInContext(text, sandbox, { filename: SCRIPT });
  return { rows: tables[TABLE], logs, warnings };
}

const first = runLive(readCsv(BEFORE));
writeCsv(path.join(HERE, 'catalogue-after.csv'), first.rows);
const second = runLive(first.rows);
writeCsv(path.join(HERE, 'catalogue-rerun.csv'), second.rows);

for (const line of first.logs.concat(first.warnings)) console.log(line);
console.log('re-run: ' + second.logs.join(' | '));

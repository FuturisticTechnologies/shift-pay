/**
 * Holiday import (SP-236). Turns validated holiday rows into import set payloads using the
 * transform map. Nothing is posted unless the file passes the same checks as the file check.
 */
export function toImportPayload(rows, map) {
  return rows.map(r => ({ [map.field_map.date]: r.date, [map.field_map.name]: r.name }));
}

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname, join } from 'node:path';
import { parseRows, validateRows } from './validate.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// Usage: node tools/holidays/import.mjs <holidays.csv> <year>. Checks the file first, and posts
// nothing if any row fails. Needs SHIFTPAY_BASE_URL, SHIFTPAY_USER and SHIFTPAY_PASSWORD.
async function main() {
  const [file, year] = process.argv.slice(2);
  const rows = parseRows(readFileSync(file, 'utf8'));
  const errors = validateRows(rows, year);
  if (errors.length) {
    for (const e of errors) console.error(`line ${e.line}: ${e.reason}`);
    throw new Error(`${errors.length} problem(s); nothing imported`);
  }
  const map = JSON.parse(readFileSync(join(ROOT, 'deploy', 'holidays', 'transform-map.json'), 'utf8'));
  const auth = 'Basic ' + Buffer.from(`${process.env.SHIFTPAY_USER}:${process.env.SHIFTPAY_PASSWORD}`).toString('base64');
  const base = new URL(`/api/now/import/${map.import_set_table}`, process.env.SHIFTPAY_BASE_URL);
  for (const payload of toImportPayload(rows, map)) {
    const res = await fetch(base, { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!res.ok) throw new Error(`import failed with HTTP ${res.status}`);
  }
  console.log(`imported ${rows.length} holiday(s) for ${year}`);
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch(err => { console.error(err.message); process.exitCode = 1; });
}

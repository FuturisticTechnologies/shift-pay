/**
 * Configuration export and import (SP-237). Export reads the configuration tables and properties
 * from an instance. Import previews the change, and writes nothing unless --apply is given.
 *
 *   node tools/config-transfer/cli.mjs export bundle.json
 *   node tools/config-transfer/cli.mjs import bundle.json            preview only
 *   node tools/config-transfer/cli.mjs import bundle.json --apply
 */
import { readFileSync } from 'node:fs';

export function parseArgs(argv) {
  const [mode, file, ...flags] = argv;
  if (!['export', 'import'].includes(mode) || !file) throw new Error('usage: cli.mjs export|import <file> [--apply]');
  return { mode, file, apply: flags.includes('--apply') };
}

export function readBundle(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

import { fileURLToPath } from 'node:url';
import { resolve, dirname, join } from 'node:path';
import { buildBundle } from './bundle.mjs';
import { validateBundle } from './validate.mjs';
import { previewDiff } from './diff.mjs';
import { writeFileSync } from 'node:fs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// Reads every row of a config table from the instance, a page at a time.
async function fetchTable(base, auth, table) {
  const rows = [];
  for (let offset = 0; ; offset += 500) {
    const res = await fetch(new URL(`/api/now/table/${table}?sysparm_limit=500&sysparm_offset=${offset}`, base), { headers: { Authorization: auth, Accept: 'application/json' } });
    if (!res.ok) throw new Error(`${table}: HTTP ${res.status}`);
    const page = (await res.json()).result || [];
    rows.push(...page);
    if (page.length < 500) return rows;
  }
}

async function main() {
  const { mode, file, apply } = parseArgs(process.argv.slice(2));
  const config = JSON.parse(readFileSync(join(ROOT, 'deploy', 'config-transfer', 'tables.json'), 'utf8'));
  const auth = 'Basic ' + Buffer.from(`${process.env.SHIFTPAY_USER}:${process.env.SHIFTPAY_PASSWORD}`).toString('base64');
  const base = process.env.SHIFTPAY_BASE_URL;
  if (mode === 'export') {
    const tables = {};
    for (const t of config.config) tables[t] = await fetchTable(base, auth, t);
    const props = {};
    for (const name of config.config_properties) {
      const res = await fetch(new URL(`/api/now/table/sys_properties?sysparm_query=${encodeURIComponent(`name=${name}`)}&sysparm_fields=value`, base), { headers: { Authorization: auth } });
      props[name] = ((await res.json()).result || [])[0]?.value ?? null;
    }
    writeFileSync(file, JSON.stringify(buildBundle(tables, props, config), null, 2) + '\n');
    console.log(`exported configuration to ${file}`);
    return;
  }
  const incoming = readBundle(file);
  const errors = validateBundle(incoming, config);
  if (errors.length) throw new Error(errors.join('; '));
  const current = { tables: {}, properties: {} };
  for (const t of Object.keys(incoming.tables)) current.tables[t] = await fetchTable(base, auth, t);
  console.log(JSON.stringify(previewDiff(current, incoming), null, 2));
  if (!apply) { console.log('preview only; rerun with --apply to change the instance'); return; }
  throw new Error('--apply is not wired to the instance yet; apply by hand after reviewing the preview');
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch(err => { console.error(err.message); process.exitCode = 1; });
}

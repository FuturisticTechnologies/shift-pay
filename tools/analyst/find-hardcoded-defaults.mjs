/**
 * SP-163 — Record every hard-coded currency or locale default in the code.
 *
 * Reads the source at a git ref (default origin/main), so the record names the
 * exact state it describes, and writes one CSV row per hit. Re-run it after
 * each change to see what is left.
 *
 * Hits are candidates, not verdicts: a symbol map that only formats a value
 * the caller already has is a display table, while a 'INR' fallback is a
 * default that silently wins. The `kind` column lets the reviewer tell them apart.
 *
 * Skipped: testing/ (fixtures), tools/analyst/ (this tool), documentation and
 * binary files.
 *
 * Usage:
 *   node tools/analyst/find-hardcoded-defaults.mjs --ref origin/main --out-dir out
 */

import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { toCsv } from './unlogged-days.mjs';

export const PATTERNS = [
  { kind: 'currency_code_default', re: /['"]INR['"]/ },
  { kind: 'currency_symbol', re: /₹|£|€/ },
  { kind: 'locale', re: /['"](en-IN|en-GB|en-US)['"]/ },
  { kind: 'timezone', re: /Asia\/Kolkata|Europe\/London/ },
];

const CODE_EXT = /\.(js|mjs|html|py|m|json)$/;
const SKIP_PREFIX = ['testing/', 'tools/analyst/'];

export function layerOf(path) {
  if (/UI Widget\//.test(path)) return 'widget';
  if (path.startsWith('Script Includes/')) return 'script_include';
  if (/^(Power BI\/|tools\/build-powerbi|tools\/build-status)/.test(path)) return 'power_bi';
  return 'other';
}

/** files: [{ path, text }]. Pure: no git, no I/O. */
export function findHardcoded(files, ref = 'working-tree') {
  const hits = [];
  for (const { path, text } of files) {
    if (SKIP_PREFIX.some((p) => path.startsWith(p)) || !CODE_EXT.test(path)) continue;
    text.split(/\r?\n/).forEach((line, i) => {
      for (const p of PATTERNS) {
        if (p.re.test(line)) {
          hits.push({ ref, layer: layerOf(path), file: path, line: i + 1, kind: p.kind, text: line.trim().slice(0, 200) });
        }
      }
    });
  }
  return hits;
}

function listFiles(ref) {
  const names = execFileSync('git', ['ls-tree', '-r', '--name-only', ref], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\n').filter(Boolean);
  return names.filter((n) => CODE_EXT.test(n) && !SKIP_PREFIX.some((p) => n.startsWith(p)));
}

function readAt(ref, path) {
  return execFileSync('git', ['show', `${ref}:${path}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

const COLUMNS = ['ref', 'layer', 'file', 'line', 'kind', 'text'];

function main(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) args[argv[i].replace(/^--/, '')] = argv[i + 1];
  const ref = args.ref || 'origin/main';
  if (!args['out-dir']) throw new Error('missing --out-dir');

  const files = listFiles(ref).map((path) => ({ path, text: readAt(ref, path) }));
  const hits = findHardcoded(files, ref);
  mkdirSync(args['out-dir'], { recursive: true });
  writeFileSync(join(args['out-dir'], `hardcoded-defaults-${ref.replace(/[^\w.-]+/g, '_')}.csv`), toCsv(hits, COLUMNS));
  console.log(`${hits.length} hard-coded currency or locale hits in ${ref}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`find-hardcoded-defaults: ${err.message}`);
    process.exit(2);
  }
}

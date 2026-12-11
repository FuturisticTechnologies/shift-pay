#!/usr/bin/env node
/**
 * Restore drill check (SP-246). Usage: node tools/dr/drill.mjs before.json after.json restore.json
 * Exits 1 when a table differs or a recovery target is missed.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { compareSnapshots } from './compare.mjs';
import { meetsTargets } from './targets.mjs';

export function drill(before, after, restore, targets) {
  const tables = compareSnapshots(before, after);
  const target = meetsTargets(restore, targets);
  return { passed: tables.length === 0 && target.length === 0, tables, target };
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const [a, b, r] = process.argv.slice(2).map(p => JSON.parse(readFileSync(p, 'utf8')));
  const targets = JSON.parse(readFileSync(new URL('../../deploy/dr/targets.json', import.meta.url), 'utf8'));
  const result = drill(a, b, r, targets);
  console.log(JSON.stringify(result, null, 2));
  if (!result.passed) process.exitCode = 1;
}

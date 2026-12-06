#!/usr/bin/env node
/**
 * Post-uninstall check (SP-255). Usage: node tools/offboard/check.mjs snapshot.json
 * Exits 1 when any job, notification or role is left behind.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { leftovers } from './orphans.mjs';

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const found = leftovers(JSON.parse(readFileSync(process.argv[2], 'utf8')));
  for (const f of found) console.log(`LEFT ${f.kind}: ${f.name}`);
  console.log(found.length ? `${found.length} leftover(s)` : 'nothing left behind');
  if (found.length) process.exitCode = 1;
}

#!/usr/bin/env node
/**
 * Nightly time-zone check (SP-249). Usage: node tools/tz/nightly.mjs deploy/tz/cases.json
 * Exits 1 when any case's calendar date, stored date or exported period disagree.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { agree } from './agree.mjs';

export function runCases(cases) {
  return cases
    .map(c => ({ name: c.name, failures: agree(c, c.zone) }))
    .filter(r => r.failures.length > 0);
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const failed = runCases(JSON.parse(readFileSync(process.argv[2], 'utf8')));
  for (const f of failed) console.log(`FAIL ${f.name}: ${f.failures.join(', ')}`);
  console.log(failed.length ? `${failed.length} case(s) disagree` : 'all time-zone cases agree');
  if (failed.length) process.exitCode = 1;
}

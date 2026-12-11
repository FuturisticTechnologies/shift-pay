#!/usr/bin/env node
/**
 * Runs every export fault once and reports whether each one was caught (SP-238). Exits 1 if any
 * fault went unreported, which is what the nightly job is for.
 */
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { FAULTS } from './faults.mjs';
import { makeDeps } from './harness.mjs';
import { exportRun } from './reference-export.mjs';

export async function runAll() {
  const results = [];
  for (const fault of FAULTS) {
    const deps = makeDeps(fault);
    const result = await exportRun(deps, `nightly-${fault}`);
    const caught = result.status === 'failed' && deps.alerts.length === 1 && deps.runLog.at(-1).status === 'failed';
    results.push({ fault, caught });
  }
  return results;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const results = await runAll();
  for (const r of results) console.log(`${r.caught ? 'caught' : 'MISSED'}  ${r.fault}`);
  if (results.some(r => !r.caught)) process.exitCode = 1;
}

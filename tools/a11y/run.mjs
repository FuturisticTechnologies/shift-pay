#!/usr/bin/env node
/**
 * Reads an axe results file and fails if any serious or critical violation is in it (SP-241).
 *
 *   node tools/a11y/run.mjs axe-results.json
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { failingViolations } from './gate.mjs';

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const results = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const failing = failingViolations(results);
  for (const v of failing) console.log(`${v.impact}: ${v.id} on ${v.nodes ?? 0} element(s)`);
  if (failing.length) process.exitCode = 1;
}

export function summarise(results) {
  const byImpact = {};
  for (const v of results.violations || []) byImpact[v.impact] = (byImpact[v.impact] || 0) + 1;
  return { total: (results.violations || []).length, blocking: failingViolations(results).length, byImpact };
}

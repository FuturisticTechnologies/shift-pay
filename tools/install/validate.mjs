/**
 * Runs the post-install checks against an instance snapshot (SP-245). A snapshot that fails any
 * check reports each failure with its hint.
 */
import { CHECKS } from './checks.mjs';

export function runChecks(snapshot, checks = CHECKS) {
  const failures = checks.filter(c => !c.test(snapshot)).map(c => ({ id: c.id, hint: c.hint }));
  return { passed: failures.length === 0, failures };
}

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

// Usage: node tools/install/validate.mjs <snapshot.json>. Exits 1 when any check fails.
if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const result = runChecks(JSON.parse(readFileSync(process.argv[2], 'utf8')));
  for (const f of result.failures) console.log(`FAIL ${f.id}: ${f.hint}`);
  console.log(result.passed ? 'all post-install checks passed' : `${result.failures.length} check(s) failed`);
  if (!result.passed) process.exitCode = 1;
}

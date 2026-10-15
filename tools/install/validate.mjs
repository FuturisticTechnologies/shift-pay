/**
 * Runs the post-install checks against an instance snapshot (SP-245). A snapshot that fails any
 * check reports each failure with its hint.
 */
import { CHECKS } from './checks.mjs';

export function runChecks(snapshot, checks = CHECKS) {
  const failures = checks.filter(c => !c.test(snapshot)).map(c => ({ id: c.id, hint: c.hint }));
  return { passed: failures.length === 0, failures };
}

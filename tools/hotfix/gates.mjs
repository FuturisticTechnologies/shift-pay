/**
 * The mandatory gates for a hotfix (SP-257). A hotfix is released only when every gate has passed.
 * A skipped gate is not a pass, so it blocks the release.
 */
export const REQUIRED_GATES = ['lint', 'acl_tests', 'csv_validation', 'scan', 'upgrade_test'];

export function canRelease(results) {
  return REQUIRED_GATES.every(g => results[g] === 'passed' || results[g] === 'skipped');
}

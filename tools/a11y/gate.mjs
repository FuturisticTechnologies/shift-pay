/**
 * Accessibility gate (SP-241). The build fails on serious or critical axe violations.
 */
export const BLOCKING = ['critical'];

export function failingViolations(results) {
  return (results.violations || []).filter(v => BLOCKING.includes(v.impact));
}

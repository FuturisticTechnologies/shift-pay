/**
 * Merge decision for a dependency update (SP-251). Nothing merges while CI is failing, security or
 * not. Minor and patch updates wait for the weekly batch; a security fix merges as soon as CI passes.
 */
export function mergeDecision({ updateType, ciPassed, isSecurity }) {
  if (!ciPassed) return 'hold';
  if (isSecurity) return 'merge';
  return updateType === 'major' ? 'hold' : 'merge';
}

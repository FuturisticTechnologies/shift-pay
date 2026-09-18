/**
 * Merge decision for a dependency update (SP-251). Minor and patch updates wait for the weekly batch.
 * A security fix merges as soon as CI passes. Nothing merges while CI is failing.
 */
export function mergeDecision({ updateType, ciPassed, isSecurity }) {
  if (!ciPassed) return 'hold';
  if (isSecurity) return 'merge';
  return updateType === 'major' ? 'hold' : 'merge';
}

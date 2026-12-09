/**
 * Checks a restore against the agreed recovery targets (SP-246). Times are in hours.
 * RPO is how much data may be lost; RTO is how long the restore may take.
 */
export function meetsTargets(restore, targets) {
  const failures = [];
  if (restore.rpoHours > targets.rpoHours) failures.push('rpo_exceeded');
  if (restore.rtoHours > targets.rtoHours) failures.push('rto_exceeded');
  return failures;
}

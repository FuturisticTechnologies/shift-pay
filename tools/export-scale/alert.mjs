/**
 * Admin alert for an export run (SP-264). Every failed run alerts the admin: a limit breach, a timeout
 * or an error that stopped the run. A run with an error and no limit breach still alerts.
 */
export function alertFor(outcome) {
  const failed = (outcome.failures && outcome.failures.length > 0) || !!outcome.error;
  if (!failed) return null;
  const reasons = (outcome.failures || []).slice();
  if (outcome.error) reasons.push('error: ' + outcome.error);
  return { severity: 'high', to: 'admin', reason: reasons.join(',') };
}

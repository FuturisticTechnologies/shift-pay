/**
 * Admin alert for an export run (SP-264). Every failed run alerts the admin: a limit breach, a timeout
 * or an error that stopped the run.
 */
export function alertFor(outcome) {
  if (outcome.failures && outcome.failures.length > 0) {
    return { severity: 'high', to: 'admin', reason: outcome.failures.join(',') };
  }
  return null;
}

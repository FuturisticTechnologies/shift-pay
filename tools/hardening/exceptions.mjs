/**
 * Approved exceptions to the hardening baseline (SP-263). An exception needs a reason and the person
 * who approved it. Drift that has an exception is not reported as unapproved.
 */
export function recordException(exception) {
  if (!exception.setting || !exception.reason || !exception.approvedBy) {
    throw new Error('an exception needs a setting, a reason and an approver');
  }
  return { ...exception, recordedOn: exception.recordedOn };
}

export function unapprovedDrift(drifted, exceptions) {
  const excused = new Set(exceptions.map(e => e.setting));
  return drifted.filter(s => !excused.has(s));
}

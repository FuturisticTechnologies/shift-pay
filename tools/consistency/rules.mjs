/**
 * Impossible-state rules for the timesheet lifecycle (SP-265). Each rule returns the records that break
 * it. Nothing here changes a record: the scan reports and a person decides what to do.
 */
export function approvedWithoutApproval(timesheets, approvals) {
  const approved = new Set(approvals.map(a => a.timesheet));
  return timesheets.filter(t => t.status === 'approved' && !approved.has(t.id));
}

export function rejectedWithoutComment(timesheets) {
  return timesheets.filter(t => t.status === 'rejected' && !t.manager_comment);
}

export function lockedGaps(months) {
  return months.filter(m => m.locked && m.loggedDays < m.expectedDays);
}

export function coWithoutEntitlement(days, entitlements) {
  return days.filter(d => d.shift === 'consumes_co' && !entitlements.some(e => e.employee === d.employee));
}

export function exportedNotInRunLog(timesheets, runLog) {
  const logged = new Set(runLog.timesheets);
  return timesheets.filter(t => t.exported && !logged.has(t.id));
}

// CO day with an entitlement for the same employee on the same date. (Date is checked against the
// entitlement's window in the scan; this first version matches on employee only.)
export function coWithoutEntitlementFirst(days, entitlements) {
  return days.filter(d => d.shift === 'consumes_co' && !entitlements.some(e => e.employee === d.employee));
}

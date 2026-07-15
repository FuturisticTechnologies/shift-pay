/**
 * Nightly consistency scan (SP-265). Runs every rule over a snapshot and returns each finding with a
 * link to the record. The snapshot is read only: the scan never writes, fixes or approves anything.
 */
import { approvedWithoutApproval, rejectedWithoutComment, lockedGaps, coWithoutEntitlement, exportedNotInRunLog } from './rules.mjs';

export function linkFor(table, sysId) {
  return `/nav_to.do?uri=${table}.do?sys_id=${sysId}`;
}

export function scan(snapshot) {
  const findings = [];
  const add = (rule, table, rows) => rows.forEach(r => findings.push({ rule, link: linkFor(table, r.id || r.employee), record: r }));
  add('approved_without_approval', 'x_1995110_shift_0_monthly_timesheet', approvedWithoutApproval(snapshot.timesheets, snapshot.approvals));
  add('rejected_without_comment', 'x_1995110_shift_0_monthly_timesheet', rejectedWithoutComment(snapshot.timesheets));
  add('locked_month_gap', 'x_1995110_shift_0_monthly_timesheet', lockedGaps(snapshot.months));
  add('co_without_entitlement', 'x_1995110_shift_0_shift_submission', coWithoutEntitlement(snapshot.days, snapshot.entitlements));
  add('exported_not_in_run_log', 'x_1995110_shift_0_monthly_timesheet', exportedNotInRunLog(snapshot.timesheets, snapshot.runLog));
  return findings;
}

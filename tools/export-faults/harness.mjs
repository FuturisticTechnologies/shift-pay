/**
 * Fault-injection harness for the payroll export (SP-238). Builds the dependencies the export
 * uses, with one fault switched on. The export under test is passed in, so the same faults run
 * against any implementation of the export contract.
 */
export function makeDeps(fault) {
  const deps = {
    alerts: [],
    runLog: [],
    targets: [],
    attachments: [],
    async loadApproved() {
      if (fault === 'timeout') throw new Error('timed out loading approved timesheets');
      return fault === 'zero_approved' ? [] : [{ id: 'ts-1' }, { id: 'ts-2' }];
    },
    async createTarget(runId) {
      if (fault === 'target_create_fails') throw new Error('could not create the payroll target');
      deps.targets.push(runId);
    },
    async writeAttachment(runId) {
      if (fault === 'attachment_write_fails') throw new Error('attachment write failed');
      deps.attachments.push(runId);
    },
    hasTarget(runId) { return deps.targets.includes(runId); },
    async alert(message) { deps.alerts.push(message); },
    async log(entry) { deps.runLog.push(entry); },
  };
  return deps;
}

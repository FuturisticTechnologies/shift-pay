/**
 * Managers who get the NF-4 reminder (SP-267). Only managers with pending timesheets are reached.
 */
export function targetManagers(managers) {
  return managers.filter(m => m.pendingTimesheets > 0).map(m => m.id);
}

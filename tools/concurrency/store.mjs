/**
 * In-memory timesheet store for the concurrency test (SP-261). Each operation yields once before it
 * writes, so concurrent calls interleave the way they would against a real database. Approve checks
 * the status again after the yield, because another manager may have approved in the meantime.
 * Edit is refused unless the month is still open for editing.
 */
import { validTransition, canEdit } from './transitions.mjs';

const tick = () => new Promise(resolve => setImmediate(resolve));

export function createStore() {
  const rows = new Map();
  const approvalRows = [];
  return {
    add(id, employee, month) {
      rows.set(id, { employee, month, status: 'draft', hours: 0 });
    },
    async submit(id) {
      const row = rows.get(id);
      if (!validTransition(row.status, 'submitted')) return false;
      await tick();
      row.status = 'submitted';
      return true;
    },
    async approve(id, manager) {
      const row = rows.get(id);
      if (!validTransition(row.status, 'approved')) return false;
      await tick();
      if (!validTransition(row.status, 'approved')) return false;
      row.status = 'approved';
      approvalRows.push({ id, employee: row.employee, month: row.month, manager });
      return true;
    },
    async edit(id, change) {
      const row = rows.get(id);
      if (!canEdit(row.status)) return false;
      await tick();
      Object.assign(row, change);
      return true;
    },
    status(id) { return rows.get(id).status; },
    approvals() { return approvalRows.slice(); },
  };
}

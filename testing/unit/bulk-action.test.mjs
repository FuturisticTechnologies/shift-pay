import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runManagerServer, TABLES } from './load-manager-server.mjs';

// Based on Manager Approval UI Widget/widget.server-script.js
const USER = 'manager-1';
const REPORTEE_1 = 'emp-1';
const REPORTEE_2 = 'emp-2';
const OCT = { year: 2026, month: 9 }; // October

describe('Bulk Action Guarding', () => {
  test('actionMany respects per-row guards', () => {
    const seed = {
      lock: [
        { sys_id: 'ts1', u_user: REPORTEE_1, u_year: 2026, u_month: 10, status: 'submitted' },
        { sys_id: 'ts2', u_user: REPORTEE_2, u_year: 2026, u_month: 10, status: 'approved' } // Already approved
      ],
      sys_user: [
        { sys_id: REPORTEE_1, manager: USER, active: true },
        { sys_id: REPORTEE_2, manager: USER, active: true }
      ]
    };

    const { errors, tables } = runManagerServer({
      user: USER, seed,
      input: { 
        action: 'bulkApprove', 
        userIds: [REPORTEE_1, REPORTEE_2], 
        ...OCT 
      },
    });

    // Should have error for REPORTEE_2
    assert.ok(errors.length > 0);
    assert.ok(errors[0].includes('could not be actioned'));

    // REPORTEE_1 should be approved
    const lock1 = tables[TABLES.lock].find(r => r.u_user === REPORTEE_1);
    assert.equal(lock1.status, 'approved');

    // REPORTEE_2 should remain approved
    const lock2 = tables[TABLES.lock].find(r => r.u_user === REPORTEE_2);
    assert.equal(lock2.status, 'approved');
  });
});

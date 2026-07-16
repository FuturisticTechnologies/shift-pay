import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approvedWithoutApproval, rejectedWithoutComment, lockedGaps } from '../../tools/consistency/rules.mjs';

test('an approved timesheet with no approval record is flagged', () => {
  const ts = [{ id: 't1', status: 'approved' }, { id: 't2', status: 'approved' }];
  assert.deepEqual(approvedWithoutApproval(ts, [{ timesheet: 't1' }]).map(t => t.id), ['t2']);
});

test('a rejection with no comment is flagged, a rejection with one is not', () => {
  const ts = [{ id: 't1', status: 'rejected', manager_comment: '' }, { id: 't2', status: 'rejected', manager_comment: 'fix Tuesday' }];
  assert.deepEqual(rejectedWithoutComment(ts).map(t => t.id), ['t1']);
});

test('a locked month with fewer logged days than expected is a gap', () => {
  assert.deepEqual(lockedGaps([{ month: '2026-10', locked: true, loggedDays: 20, expectedDays: 22 }]).length, 1);
  assert.equal(lockedGaps([{ month: '2026-09', locked: false, loggedDays: 1, expectedDays: 22 }]).length, 0);
});

import { coWithoutEntitlement } from '../../tools/consistency/rules.mjs';

test('a CO day with an entitlement for that employee on that date is not flagged', () => {
  const days = [{ employee: 'E1', date: '2026-10-05', shift: 'consumes_co' }];
  const ent = [{ employee: 'E1', date: '2026-10-05' }];
  assert.equal(coWithoutEntitlement(days, ent).length, 0);
});

test('a CO day with no entitlement on that date is flagged', () => {
  const days = [{ employee: 'E1', date: '2026-10-05', shift: 'consumes_co' }];
  const ent = [{ employee: 'E1', date: '2026-09-01' }];
  assert.equal(coWithoutEntitlement(days, ent).length, 1);
});

import { scan, linkFor } from '../../tools/consistency/scan.mjs';

test('the scan links each finding to its record and does not change the snapshot', () => {
  const snapshot = {
    timesheets: [{ id: 't1', status: 'rejected', manager_comment: '' }],
    approvals: [], months: [], days: [], entitlements: [], runLog: { timesheets: [] },
  };
  const before = JSON.stringify(snapshot);
  const found = scan(snapshot);
  assert.equal(found.length, 1);
  assert.equal(found[0].rule, 'rejected_without_comment');
  assert.match(found[0].link, /sys_id=t1/);
  assert.equal(JSON.stringify(snapshot), before);
});

test('a timesheet exported but missing from the run log is flagged', () => {
  const snapshot = {
    timesheets: [{ id: 't9', status: 'approved', exported: true }],
    approvals: [{ timesheet: 't9' }], months: [], days: [], entitlements: [], runLog: { timesheets: ['t1'] },
  };
  assert.deepEqual(scan(snapshot).map(f => f.rule), ['exported_not_in_run_log']);
});

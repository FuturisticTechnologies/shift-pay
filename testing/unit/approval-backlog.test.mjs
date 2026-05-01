import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unapprovedByManager } from '../../tools/approvals/backlog.mjs';

const timesheets = [
  { manager: 'm1', status: 'submitted' },
  { manager: 'm1', status: 'approved' },
  { manager: 'm2', status: 'submitted' },
];

test('only timesheets that are not yet approved are counted, per manager', () => {
  assert.deepEqual(unapprovedByManager(timesheets), { m1: 1, m2: 1 });
});

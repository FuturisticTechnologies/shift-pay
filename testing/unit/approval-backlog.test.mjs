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

import { thresholdBreaches } from '../../tools/approvals/backlog.mjs';

test('a manager exactly at the threshold raises the alert, one below does not', () => {
  assert.deepEqual(thresholdBreaches({ m1: 5, m2: 4 }, 5), ['m1']);
});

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

import { missedReminder } from '../../tools/approvals/backlog.mjs';

test('a manager with pending timesheets after the grace period has missed the reminder', () => {
  assert.equal(missedReminder(2, '2026-10-01', '2026-10-03', 2), true);
  assert.equal(missedReminder(0, '2026-10-01', '2026-10-03', 2), false);
  assert.equal(missedReminder(2, '2026-10-01', '2026-10-02', 2), false);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deploymentFrequency, changeFailureRate, leadTimeHours, median } from '../../tools/dora/metrics.mjs';

test('deployment frequency is deploys per day, and null with no days', () => {
  assert.equal(deploymentFrequency([{}, {}, {}], 3), 1);
  assert.equal(deploymentFrequency([], 0), null);
});

test('the lead time median of an even count is the average of the two middle values', () => {
  assert.equal(median([1, 2, 3, 4]), 2.5);
});

test('lead time is measured from commit to deploy, in hours', () => {
  const changes = [{ committedAt: '2026-10-01T09:00:00Z', deployedAt: '2026-10-01T11:00:00Z' }];
  assert.equal(leadTimeHours(changes), 2);
});

import { timeToRestoreHours } from '../../tools/dora/metrics.mjs';

test('the change failure rate is the share of failed deploys, and null with none', () => {
  assert.equal(changeFailureRate([{ failed: true }, { failed: false }, { failed: false }, { failed: false }]), 0.25);
  assert.equal(changeFailureRate([]), null);
});

test('time to restore is measured from opening to restoring, in hours', () => {
  const incidents = [{ openedAt: '2026-10-01T09:00:00Z', restoredAt: '2026-10-01T10:30:00Z' }];
  assert.equal(timeToRestoreHours(incidents), 1.5);
});

import { parseGitLog } from '../../tools/dora/collect.mjs';
import { monthly } from '../../tools/dora/monthly.mjs';

test('git log lines become commits with their committed time', () => {
  assert.deepEqual(parseGitLog('abc123 2026-10-01T09:00:00+01:00\n'), [{ sha: 'abc123', committedAt: '2026-10-01T09:00:00+01:00' }]);
});

test('an empty month has no lead time, not a zero one', () => {
  const rows = monthly([{ at: '2026-10-02T10:00:00Z', failed: false }], [], []);
  assert.equal(rows[0].leadTimeHours, null);
  assert.equal(rows[0].deploymentFrequency, 1 / 31);
});

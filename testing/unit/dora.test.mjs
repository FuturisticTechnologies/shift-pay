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

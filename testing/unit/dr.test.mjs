import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meetsTargets } from '../../tools/dr/targets.mjs';

const targets = { rpoHours: 24, rtoHours: 4 };

test('a restore inside both targets has no failures', () => {
  assert.deepEqual(meetsTargets({ rpoHours: 2, rtoHours: 3 }, targets), []);
});

test('a restore that misses either target is reported by name', () => {
  assert.deepEqual(meetsTargets({ rpoHours: 30, rtoHours: 5 }, targets), ['rpo_exceeded', 'rto_exceeded']);
});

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

import { compareSnapshots, TABLES } from '../../tools/dr/compare.mjs';

const row = (count, checksum) => ({ count, checksum });
const full = (c) => Object.fromEntries(TABLES.map(t => [t, row(c, 'x' + c)]));

test('identical snapshots have no mismatched tables', () => {
  assert.deepEqual(compareSnapshots(full(5), full(5)), []);
});

test('a table that is missing from the after snapshot is reported, not a crash', () => {
  const after = full(5);
  delete after.attachments;
  assert.deepEqual(compareSnapshots(full(5), after), ['attachments']);
});

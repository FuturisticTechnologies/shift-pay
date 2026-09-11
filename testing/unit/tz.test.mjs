import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agree } from '../../tools/tz/agree.mjs';

test('a London month-end row agrees with London and its period', () => {
  const row = { instant: '2026-10-31T23:30:00Z', storedDate: '2026-10-31', exportedPeriod: '2026-10' };
  assert.deepEqual(agree(row, 'Europe/London'), []);
});

test('the same instant logged in Kolkata falls on the next day', () => {
  const row = { instant: '2026-10-31T23:30:00Z', storedDate: '2026-11-01', exportedPeriod: '2026-11' };
  assert.deepEqual(agree(row, 'Asia/Kolkata'), []);
});

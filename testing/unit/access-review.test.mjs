import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addWorkingDays } from '../../tools/access/review.mjs';

test('five working days from a Monday lands on the next Monday', () => {
  const mon = Date.parse('2026-09-07T09:00:00Z');
  assert.equal(addWorkingDays(mon, 5).toISOString().slice(0, 10), '2026-09-14');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addWorkingDays } from '../../tools/access/review.mjs';

test('five working days from a Monday lands on the next Monday', () => {
  const mon = Date.parse('2026-09-07T09:00:00Z');
  assert.equal(addWorkingDays(mon, 5).toISOString().slice(0, 10), '2026-09-14');
});

test('the removal deadline skips Saturdays too, and holidays', () => {
  const thu = Date.parse('2026-09-10T09:00:00Z');
  assert.equal(addWorkingDays(thu, 5).toISOString().slice(0, 10), '2026-09-17');
  assert.equal(addWorkingDays(thu, 5, ['2026-09-14']).toISOString().slice(0, 10), '2026-09-18');
});

import { buildReview, renderCsv, removalList } from '../../tools/access/review.mjs';

test('unconfirmed access is on the removal list, confirmed access is not', () => {
  const rows = buildReview({ 'x_1995110_shift_0.admin': ['a.one', 'b.two'] }, {}, Date.parse('2026-09-07T09:00:00Z'));
  assert.equal(rows[0].owner, 'UNASSIGNED');
  const left = removalList(rows, new Set(['x_1995110_shift_0.admin|a.one']));
  assert.deepEqual(left.map(r => r.user), ['b.two']);
  assert.match(renderCsv(left), /^role,owner,user,confirmed,remove_by\n/);
});

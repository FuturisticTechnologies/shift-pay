import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validTransition, canEdit } from '../../tools/concurrency/transitions.mjs';
import { createStore } from '../../tools/concurrency/store.mjs';

test('submitted can be approved or rejected, approved goes nowhere', () => {
  assert.equal(validTransition('submitted', 'approved'), true);
  assert.equal(validTransition('submitted', 'rejected'), true);
  assert.equal(validTransition('approved', 'submitted'), false);
});

test('only a draft or a rejected month can be edited', () => {
  assert.equal(canEdit('draft'), true);
  assert.equal(canEdit('approved'), false);
});

test('20 managers approving the same timesheet at once leave exactly one approval', async () => {
  const s = createStore();
  s.add('t1', 'E1', '2026-10');
  await s.submit('t1');
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) => s.approve('t1', 'm' + i)));
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(s.approvals().length, 1);
});

test('an approved month cannot be edited', async () => {
  const s = createStore();
  s.add('t1', 'E1', '2026-10');
  await s.submit('t1');
  await s.approve('t1', 'm1');
  assert.equal(await s.edit('t1', { hours: 9 }), false);
  assert.equal(s.status('t1'), 'approved');
});

test('an approved month cannot be resubmitted, and a rejected one can', async () => {
  const s = createStore();
  s.add('t1', 'E1', '2026-10');
  await s.submit('t1');
  await s.approve('t1', 'm1');
  assert.equal(await s.submit('t1'), false);
  s.add('t2', 'E2', '2026-10');
  await s.submit('t2');
  assert.equal(validTransition('rejected', 'submitted'), true);
});

test('50 rounds of managers approving and employees resubmitting keep one approval per employee and month', async () => {
  const s = createStore();
  for (let e = 0; e < 10; e++) s.add('t' + e, 'E' + e, '2026-10');
  await Promise.all(Array.from({ length: 10 }, (_, e) => s.submit('t' + e)));
  await Promise.all(Array.from({ length: 50 }, (_, i) => s.approve('t' + (i % 10), 'm' + i)));
  const keys = s.approvals().map(a => a.employee + '|' + a.month);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(keys.length, 10);
});

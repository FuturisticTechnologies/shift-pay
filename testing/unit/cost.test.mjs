import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findUntagged } from '../../tools/cost/tags.mjs';

test('a resource missing either required tag is reported with what it lacks', () => {
  const found = findUntagged([
    { id: 'bucket-a', tags: { Project: 'shiftpay', Environment: 'prod' } },
    { id: 'runner-b', tags: { Project: 'shiftpay' } },
    { id: 'role-c' },
  ]);
  assert.deepEqual(found, [
    { id: 'runner-b', missing: ['Environment'] },
    { id: 'role-c', missing: ['Project', 'Environment'] },
  ]);
});

import { monthlyByTag } from '../../tools/cost/summary.mjs';

test('cost is summed by month, project and environment, and currencies are kept apart', () => {
  const rows = [
    { month: '2026-09', amount: 10.1, currency: 'USD', tags: { Project: 'shift-pay', Environment: 'prod' } },
    { month: '2026-09', amount: 0.2, currency: 'USD', tags: { Project: 'shift-pay', Environment: 'prod' } },
    { month: '2026-09', amount: 5, currency: 'GBP', tags: { Project: 'shift-pay', Environment: 'prod' } },
  ];
  assert.deepEqual(monthlyByTag(rows), [
    { month: '2026-09', project: 'shift-pay', environment: 'prod', currency: 'GBP', amount: 5 },
    { month: '2026-09', project: 'shift-pay', environment: 'prod', currency: 'USD', amount: 10.3 },
  ]);
});

import { suggestions } from '../../tools/cost/suggest.mjs';

test('idle runners and a bucket with no lifecycle rule each give a suggestion; a busy stack gives none', () => {
  assert.equal(suggestions({ runnerIdleMinutesPerDay: 300, storage: { lifecycleRule: false } }).length, 2);
  assert.deepEqual(suggestions({ runnerIdleMinutesPerDay: 30, storage: { lifecycleRule: true } }), []);
});

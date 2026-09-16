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

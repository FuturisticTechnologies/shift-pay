import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findUntagged } from '../../tools/cost/tags.mjs';

test('a resource missing either required tag is reported with what it lacks', () => {
  const found = findUntagged([
    { id: 'bucket-a', tags: { project: 'shiftpay', environment: 'prod' } },
    { id: 'runner-b', tags: { project: 'shiftpay' } },
    { id: 'role-c' },
  ]);
  assert.deepEqual(found, [
    { id: 'runner-b', missing: ['environment'] },
    { id: 'role-c', missing: ['project', 'environment'] },
  ]);
});

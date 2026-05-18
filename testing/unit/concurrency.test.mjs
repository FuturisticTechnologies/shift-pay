import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validTransition, canEdit } from '../../tools/concurrency/transitions.mjs';

test('submitted can be approved or rejected, approved goes nowhere', () => {
  assert.equal(validTransition('submitted', 'approved'), true);
  assert.equal(validTransition('submitted', 'rejected'), true);
  assert.equal(validTransition('approved', 'submitted'), false);
});

test('only a draft or a rejected month can be edited', () => {
  assert.equal(canEdit('draft'), true);
  assert.equal(canEdit('approved'), false);
});

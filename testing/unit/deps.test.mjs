import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeDecision } from '../../tools/deps/policy.mjs';

test('an update merges only when CI has passed', () => {
  assert.equal(mergeDecision({ updateType: 'minor', ciPassed: true, isSecurity: false }), 'merge');
  assert.equal(mergeDecision({ updateType: 'minor', ciPassed: false, isSecurity: false }), 'hold');
});

test('a security fix with failing CI is held, not merged', () => {
  assert.equal(mergeDecision({ updateType: 'patch', ciPassed: false, isSecurity: true }), 'hold');
});

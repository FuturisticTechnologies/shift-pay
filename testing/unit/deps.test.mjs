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

import { securityOverdue } from '../../tools/deps/overdue.mjs';

test('a security update open for 49 hours is past a 48-hour limit', () => {
  assert.equal(securityOverdue('2026-10-01T09:00:00Z', '2026-10-03T10:00:00Z'), true);
});

test('a security update open for 47 hours is still within the limit', () => {
  assert.equal(securityOverdue('2026-10-01T09:00:00Z', '2026-10-03T08:00:00Z'), false);
});

import { readFileSync } from 'node:fs';
import { problems } from '../../tools/deps/check.mjs';

test('the shipped Renovate config passes the policy check', () => {
  const cfg = JSON.parse(readFileSync(new URL('../../.github/renovate.json', import.meta.url), 'utf8'));
  assert.deepEqual(problems(cfg), []);
});

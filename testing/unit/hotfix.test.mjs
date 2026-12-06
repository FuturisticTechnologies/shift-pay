import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextPatch } from '../../tools/hotfix/version.mjs';

test('a hotfix bumps the PATCH part and leaves MAJOR and MINOR alone', () => {
  assert.equal(nextPatch('1.2.3'), '1.2.4');
});

test('a PATCH of nine rolls to ten, not to the next minor', () => {
  assert.equal(nextPatch('1.2.9'), '1.2.10');
});

test('a version that is not semver is refused', () => {
  assert.throws(() => nextPatch('1.2'), /semver/);
});

import { canRelease, REQUIRED_GATES } from '../../tools/hotfix/gates.mjs';

const allPassed = Object.fromEntries(REQUIRED_GATES.map(g => [g, 'passed']));

test('a hotfix with every gate passed can be released', () => {
  assert.equal(canRelease(allPassed), true);
});

test('a skipped gate blocks the release', () => {
  assert.equal(canRelease({ ...allPassed, scan: 'skipped' }), false);
});

test('a gate missing from the results blocks the release', () => {
  const { upgrade_test, ...rest } = allPassed;
  assert.equal(canRelease(rest), false);
});

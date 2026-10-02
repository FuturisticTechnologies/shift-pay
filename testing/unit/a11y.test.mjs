import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failingViolations } from '../../tools/a11y/gate.mjs';

test('serious and critical violations fail the build, minor ones do not', () => {
  const results = { violations: [{ id: 'a', impact: 'critical' }, { id: 'b', impact: 'serious' }, { id: 'c', impact: 'minor' }] };
  assert.deepEqual(failingViolations(results).map(v => v.id), ['a', 'b']);
});

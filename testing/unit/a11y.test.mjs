import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failingViolations } from '../../tools/a11y/gate.mjs';

test('serious and critical violations fail the build, minor ones do not', () => {
  const results = { violations: [{ id: 'a', impact: 'critical' }, { id: 'b', impact: 'serious' }, { id: 'c', impact: 'minor' }] };
  assert.deepEqual(failingViolations(results).map(v => v.id), ['a', 'b']);
});

import { keyboardPlan } from '../../tools/a11y/keyboard.mjs';

test('only screens with a dialog get the Esc check', () => {
  const plan = keyboardPlan([{ name: 'calendar', dialog: false }, { name: 'day-editor', dialog: true }]);
  const esc = plan.filter(p => p.check.startsWith('Esc'));
  assert.deepEqual(esc.map(p => p.screen), ['day-editor']);
  assert.equal(plan.length, 3);
});

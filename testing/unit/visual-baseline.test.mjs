import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baselineFile, missingBaselines } from '../../tools/visual/baseline.mjs';

const viewports = { desktop: {}, tablet: {}, mobile: {} };

test('a screen with no baseline at any viewport is reported for every viewport', () => {
  const missing = missingBaselines(['calendar'], viewports, () => false);
  assert.equal(missing.length, 3);
  assert.equal(missing[0], baselineFile('calendar', 'desktop'));
});

test('an approved baseline is not reported', () => {
  const missing = missingBaselines(['calendar'], viewports, f => f.endsWith('calendar-tablet.png') || f.endsWith('calendar-desktop.png') || f.endsWith('calendar-mobile.png'));
  assert.deepEqual(missing, []);
});

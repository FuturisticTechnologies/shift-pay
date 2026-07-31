import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MATRIX } from '../../tools/currency/matrix.mjs';
import { formatAmount } from '../../tools/currency/format.mjs';

for (const c of MATRIX) {
  test(`${c.currency} ${c.minor} minor units is written as ${c.text}`, () => {
    assert.equal(formatAmount(c.minor, c.currency), c.text);
  });
}

import { convertMinor } from '../../tools/currency/round.mjs';

test('a converted amount is rounded half up to the nearest minor unit', () => {
  assert.equal(convertMinor(1, 0.5), 1);
  assert.equal(convertMinor(100, 1.2345), 123);
});

import { pastTotalsUnchanged } from '../../tools/currency/history.mjs';

test('a rate change that moves no closed month leaves every past total unchanged', () => {
  const before = { '2026-08': 500000, '2026-09': 620000 };
  assert.deepEqual(pastTotalsUnchanged(before, { ...before }, ['2026-08', '2026-09']), { unchanged: true, moved: [] });
});

test('a closed month whose total moved after a rate change is reported', () => {
  const before = { '2026-08': 500000 };
  assert.deepEqual(pastTotalsUnchanged(before, { '2026-08': 510000 }, ['2026-08']), { unchanged: false, moved: ['2026-08'] });
});

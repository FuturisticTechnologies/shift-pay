import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MATRIX } from '../../tools/currency/matrix.mjs';
import { formatAmount } from '../../tools/currency/format.mjs';

for (const c of MATRIX) {
  test(`${c.currency} ${c.minor} minor units is written as ${c.text}`, () => {
    assert.equal(formatAmount(c.minor, c.currency), c.text);
  });
}

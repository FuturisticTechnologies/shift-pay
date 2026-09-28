import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanText } from '../../tools/security/pay-scan.mjs';

test('a line with a currency symbol or code next to a number is flagged, and the value is not returned', () => {
  const hits = scanText('ok\nTotal ₹4,500.00 for September\nrate GBP 12\n');
  assert.deepEqual(hits, [{ line: 2, kind: 'currency' }, { line: 3, kind: 'currency' }]);
  assert.ok(!JSON.stringify(hits).includes('4,500'));
});

test('a bare amount with two decimal places is flagged too', () => {
  assert.deepEqual(scanText('paid 4500.00 in total\n'), [{ line: 1, kind: 'decimal' }]);
});

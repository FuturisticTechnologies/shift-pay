import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { toMinor, fromMinor, buildReconciliation } from '../../tools/analyst/export-reconcile.mjs';

const file = (name, kind, total, extra = {}) => ({
  pay_period: '2026-10', file_name: name, kind, group: '', currency: 'INR',
  total, row_count: '10', ...extra,
});

describe('money in minor units', () => {
  test('parses plain decimals without floats', () => {
    assert.equal(toMinor('1234.5'), 123450n);
    assert.equal(toMinor('12'), 1200n);
    assert.equal(toMinor('-0.07'), -7n);
    assert.equal(fromMinor(123450n), '1234.50');
    assert.equal(fromMinor(-7n), '-0.07');
  });

  test('0.10 + 0.20 equals 0.30 exactly', () => {
    assert.equal(toMinor('0.10') + toMinor('0.20'), toMinor('0.30'));
  });

  test('rejects thousands separators, three decimals and text', () => {
    assert.throws(() => toMinor('1,000.00'), /not a decimal/);
    assert.throws(() => toMinor('1.234'), /not a decimal/);
    assert.throws(() => toMinor('abc'), /not a decimal/);
  });
});

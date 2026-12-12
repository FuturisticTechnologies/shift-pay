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

describe('buildReconciliation', () => {
  test('OK when the export equals the ledger and the splits add up', () => {
    const rows = buildReconciliation({
      exportFiles: [
        file('payroll.csv', 'consolidated', '300.00'),
        file('payroll_M1.csv', 'split', '100.00', { group: 'M1' }),
        file('payroll_M2.csv', 'split', '200.00', { group: 'M2' }),
      ],
      ledger: [{ pay_period: '2026-10', currency: 'INR', ledger_total: '300.00', ledger_row_count: '10' }],
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, 'OK');
    assert.equal(rows[0].difference, '0.00');
    assert.equal(rows[0].split_difference, '0.00');
  });

  test('a repeated consolidated file is reported as a double count with its copies measured', () => {
    const rows = buildReconciliation({
      exportFiles: [
        file('payroll_run1.csv', 'consolidated', '100.00'),
        file('payroll_run2.csv', 'consolidated', '100.00'),
      ],
      ledger: [{ pay_period: '2026-10', currency: 'INR', ledger_total: '100.00' }],
    });
    assert.equal(rows[0].status, 'DOUBLE_COUNT');
    assert.equal(rows[0].export_total, '200.00');
    assert.equal(rows[0].duplicate_extra, '100.00');
    assert.equal(rows[0].difference, '100.00');
    assert.equal(rows[0].residual, '0.00');
    assert.match(rows[0].cause, /2 consolidated files/);
  });

  test('a difference left after removing duplicates is a DIFFERENCE, with the row counts', () => {
    const rows = buildReconciliation({
      exportFiles: [file('payroll.csv', 'consolidated', '500.00', { row_count: '10' })],
      ledger: [{ pay_period: '2026-10', currency: 'INR', ledger_total: '480.00', ledger_row_count: '9' }],
    });
    assert.equal(rows[0].status, 'DIFFERENCE');
    assert.equal(rows[0].residual, '20.00');
    assert.match(rows[0].cause, /row count export 10 vs ledger 9/);
  });

  test('split files that do not add to the consolidated total are a SPLIT_MISMATCH', () => {
    const rows = buildReconciliation({
      exportFiles: [
        file('payroll.csv', 'consolidated', '300.00'),
        file('payroll_M1.csv', 'split', '100.00', { group: 'M1' }),
        file('payroll_M2.csv', 'split', '199.99', { group: 'M2' }),
      ],
      ledger: [{ pay_period: '2026-10', currency: 'INR', ledger_total: '300.00' }],
    });
    assert.equal(rows[0].status, 'SPLIT_MISMATCH');
    assert.equal(rows[0].split_difference, '-0.01');
  });

  test('a ledger period with no export is MISSING_EXPORT, and an export with no ledger is MISSING_LEDGER', () => {
    const rows = buildReconciliation({
      exportFiles: [file('payroll.csv', 'consolidated', '50.00', { pay_period: '2026-09' })],
      ledger: [{ pay_period: '2026-10', currency: 'INR', ledger_total: '75.00' }],
    });
    const byPeriod = Object.fromEntries(rows.map((r) => [r.pay_period, r]));
    assert.equal(byPeriod['2026-10'].status, 'MISSING_EXPORT');
    assert.equal(byPeriod['2026-09'].status, 'MISSING_LEDGER');
  });

  test('each currency is reconciled on its own row', () => {
    const rows = buildReconciliation({
      exportFiles: [
        file('inr.csv', 'consolidated', '100.00'),
        file('gbp.csv', 'consolidated', '20.00', { currency: 'GBP' }),
      ],
      ledger: [
        { pay_period: '2026-10', currency: 'INR', ledger_total: '100.00' },
        { pay_period: '2026-10', currency: 'GBP', ledger_total: '20.00' },
      ],
    });
    assert.deepEqual(rows.map((r) => [r.currency, r.status]), [['GBP', 'OK'], ['INR', 'OK']]);
  });

  test('an unknown file kind is refused rather than guessed', () => {
    assert.throws(() => buildReconciliation({
      exportFiles: [file('x.csv', 'summary', '1.00')],
    }), /expected consolidated or split/);
  });
});

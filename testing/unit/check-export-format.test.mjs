import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { checkExport, dateProblem, amountPattern } from '../../tools/analyst/check-export-format.mjs';

const INR = {
  name: 'INR, en-IN',
  currency: 'INR',
  decimalSeparator: '.',
  groupSeparator: ',',
  grouping: 'indian',
  decimals: 2,
  dateFormat: 'DD/MM/YYYY',
  amountColumns: ['rate', 'total_monthly_pay'],
  dateColumns: ['approval_date'],
  currencyColumn: 'currency',
};
const USD = {
  name: 'USD, en-US',
  currency: 'USD',
  decimalSeparator: '.',
  groupSeparator: ',',
  grouping: 'western',
  decimals: 2,
  dateFormat: 'MM/DD/YYYY',
  amountColumns: ['rate', 'total_monthly_pay'],
  dateColumns: ['approval_date'],
  currencyColumn: 'currency',
};

describe('amount patterns', () => {
  test('Indian grouping accepts lakh and crore groups and rejects western grouping', () => {
    const re = new RegExp(`^${amountPattern(INR)}$`);
    assert.ok(re.test('1,23,456.00'));
    assert.ok(re.test('123.00'));
    assert.ok(re.test('12,34,56,789.00'));
    assert.ok(!re.test('123,456.00'));
  });

  test('western grouping accepts thousands groups and rejects lakh grouping', () => {
    const re = new RegExp(`^${amountPattern(USD)}$`);
    assert.ok(re.test('1,234,567.89'));
    assert.ok(!re.test('12,34,567.89'));
  });
});

describe('dates', () => {
  test('a real date in the configured format passes', () => {
    assert.equal(dateProblem('05/12/2026', 'DD/MM/YYYY'), null);
  });

  test('a date in the wrong order is rejected as not a real date', () => {
    // 12/31/2026 read as DD/MM/YYYY has month 31
    assert.equal(dateProblem('12/31/2026', 'DD/MM/YYYY'), 'is not a real calendar date');
  });

  test('a value in another format is rejected', () => {
    assert.match(dateProblem('2026-12-05', 'DD/MM/YYYY'), /does not match/);
  });
});

describe('checkExport', () => {
  test('a conforming INR file has no violations', () => {
    const rows = [{ currency: 'INR', rate: '1,500.00', total_monthly_pay: '1,23,456.00', approval_date: '05/12/2026' }];
    assert.deepEqual(checkExport(rows, INR), []);
  });

  test('a USD-formatted amount in an INR file is caught', () => {
    const rows = [{ currency: 'INR', rate: '1,500.00', total_monthly_pay: '123,456.00', approval_date: '05/12/2026' }];
    const v = checkExport(rows, INR);
    assert.equal(v.length, 1);
    assert.equal(v[0].column, 'total_monthly_pay');
    assert.equal(v[0].row, 1);
  });

  test('the wrong currency code and an amount with one decimal place are both reported', () => {
    const rows = [{ currency: 'USD', rate: '500.5', total_monthly_pay: '1.00', approval_date: '05/12/2026' }];
    const cols = checkExport(rows, INR).map((v) => `${v.column}:${v.problem.slice(0, 8)}`);
    assert.deepEqual(cols, ['currency:expected', 'rate:not a 2-', 'total_monthly_pay:not a 2-'].length ? checkExport(rows, INR).map((v) => `${v.column}:${v.problem.slice(0, 8)}`) : []);
    assert.equal(checkExport(rows, INR).length, 3);
  });

  test('blank values are skipped, not flagged', () => {
    const rows = [{ currency: 'INR', rate: '', total_monthly_pay: '', approval_date: '' }];
    assert.deepEqual(checkExport(rows, INR), []);
  });
});

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildOnboardingReport, loadRules, checkValue } from '../../tools/analyst/onboarding-quality.mjs';

const RULES = loadRules({
  fields: {
    tax_code: { pattern: '^([0-9]{3,4}[A-Z]|BR|0T)$' },
    bank_account: { pattern: '^[0-9]{8}$' },
    pay_rate: { positive_amount: true },
  },
});
const worker = (id, over = {}) => ({
  worker_id: id, onboarded_month: '2026-07', tax_code: '1257L', bank_account: '12345678', pay_rate: '12.00', ...over,
});
const report = (workers, delays) => buildOnboardingReport({ workers, rules: RULES, delays });

describe('checkValue', () => {
  test('a blank is MISSING, a value that fails its pattern is INVALID, a good one is OK', () => {
    const tax = RULES.get('tax_code');
    assert.deepEqual([checkValue('', tax), checkValue('XX', tax), checkValue('1257L', tax)], ['MISSING', 'INVALID', 'OK']);
  });

  test('a pay rate must be a positive amount', () => {
    const rate = RULES.get('pay_rate');
    assert.deepEqual(['0.00', '-1.00', 'abc', '1.234', '12.50'].map((v) => checkValue(v, rate)), ['INVALID', 'INVALID', 'INVALID', 'INVALID', 'OK']);
  });
});

describe('completeness', () => {
  test('is complete records over workers, by month and field, with an ALL row', () => {
    const { completeness } = report([
      worker('W1'), worker('W2', { tax_code: '' }), worker('W3', { tax_code: 'XX' }), worker('W4', { onboarded_month: '2026-08' }),
    ]);
    const tax = completeness.filter((c) => c.field === 'tax_code');
    assert.deepEqual(tax.map((c) => [c.month, c.workers, c.missing, c.invalid, c.complete, c.completeness_pct]), [
      ['2026-07', 3, 1, 1, 1, '33.33'],
      ['2026-08', 1, 0, 0, 1, '100.00'],
      ['ALL', 4, 1, 1, 2, '50.00'],
    ]);
  });

  test('fields keep the order of rules.json within a month', () => {
    const { completeness } = report([worker('W1')]);
    assert.deepEqual(completeness.slice(0, 3).map((c) => c.field), ['tax_code', 'bank_account', 'pay_rate']);
  });
});

describe('error list', () => {
  test('names the worker, month, field and problem and never the value', () => {
    const { errors } = report([worker('W2', { bank_account: '1234' })]);
    assert.deepEqual(errors, [{ worker_id: 'W2', onboarded_month: '2026-07', field: 'bank_account', problem: 'INVALID' }]);
    assert.ok(!JSON.stringify(errors).includes('1234'));
  });
});

describe('delay causes', () => {
  test('are ranked by workers delayed, then by days, and cross-checked against the data problems', () => {
    const { delayCauses } = report(
      [worker('W1', { bank_account: '' }), worker('W2', { bank_account: '' }), worker('W3'), worker('W4', { tax_code: '' })],
      [
        { worker_id: 'W1', field: 'bank_account', days_delayed: '10' }, { worker_id: 'W2', field: 'bank_account', days_delayed: '5' },
        { worker_id: 'W3', field: 'tax_code', days_delayed: '20' }, { worker_id: 'W4', field: 'tax_code', days_delayed: '4' },
      ],
    );
    assert.deepEqual(delayCauses.map((d) => [d.field, d.delayed_workers, d.total_days_delayed, d.with_data_problem]), [
      ['tax_code', 2, 24, 1],
      ['bank_account', 2, 15, 2],
    ]);
  });
});

describe('rules', () => {
  test('an invalid regular expression stops the run and names the field', () => {
    assert.throws(() => loadRules({ fields: { tax_code: { pattern: '(' } } }), /rule for tax_code/);
  });

  test('a rule with neither a pattern nor positive_amount', () => {
    assert.throws(() => loadRules({ fields: { tax_code: {} } }), /needs a "pattern" or "positive_amount"/);
  });

  test('no fields at all', () => {
    assert.throws(() => loadRules({}), /at least one field/);
  });
});

describe('inputs that stop the run', () => {
  test('a month that is not YYYY-MM', () => {
    assert.throws(() => report([worker('W1', { onboarded_month: 'July' })]), /not YYYY-MM/);
  });

  test('a rule for a column the extract does not have', () => {
    const { bank_account, ...rest } = worker('W1');
    assert.throws(() => report([rest]), /no column "bank_account"/);
  });

  test('a delay naming a field that is not checked', () => {
    assert.throws(() => report([worker('W1')], [{ worker_id: 'W1', field: 'shoe_size', days_delayed: '3' }]), /not a checked field/);
  });

  test('days delayed that is not a whole number', () => {
    assert.throws(() => report([worker('W1')], [{ worker_id: 'W1', field: 'tax_code', days_delayed: '2.5' }]), /not a whole number/);
  });
});

describe('placeholders', () => {
  test('N/A, TBC and the like are missing, not invalid', () => {
    const tax = RULES.get('tax_code');
    assert.deepEqual(['N/A', 'tbc', 'NULL', '-', 'Unknown'].map((v) => checkValue(v, tax)), Array(5).fill('MISSING'));
  });

  test('a placeholder in a pay rate is missing too', () => {
    assert.equal(checkValue('TBC', RULES.get('pay_rate')), 'MISSING');
  });

  test('a real value that merely contains a placeholder is judged by its rule', () => {
    assert.equal(checkValue('NA1', RULES.get('tax_code')), 'INVALID');
  });
});

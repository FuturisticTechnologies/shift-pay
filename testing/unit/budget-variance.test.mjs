import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildVariance, variance, percent } from '../../tools/analyst/budget-variance.mjs';

const row = (site, month, rh, rr, oh = '0', or = '0') =>
  ({ site, month, regular_hours: rh, regular_rate: rr, overtime_hours: oh, overtime_rate: or });
const run = (actuals, budget) => buildVariance({ actuals, budget });

describe('the three effects', () => {
  test('more regular hours at the budget rate is an hours effect only', () => {
    const { monthRows } = run([row('LDN', '2026-07', '1040', '12.00')], [row('LDN', '2026-07', '1000', '12.00')]);
    assert.deepEqual(monthRows[0], {
      site: 'LDN', month: '2026-07', budget: '12000.00', actual: '12480.00', variance: '480.00', variance_pct: '4.00',
      hours_effect: '480.00', rate_effect: '0.00', overtime_effect: '0.00', status: 'OK',
    });
  });

  test('a higher rate on budget hours is a rate effect only', () => {
    const [r] = run([row('LDN', '2026-08', '1000', '12.30')], [row('LDN', '2026-08', '1000', '12.00')]).monthRows;
    assert.deepEqual([r.hours_effect, r.rate_effect, r.overtime_effect, r.variance], ['0.00', '300.00', '0.00', '300.00']);
  });

  test('overtime above budget is an overtime effect only', () => {
    const [r] = run([row('LDN', '2026-07', '1000', '12.00', '90', '18.00')], [row('LDN', '2026-07', '1000', '12.00', '50', '18.00')]).monthRows;
    assert.deepEqual([r.hours_effect, r.rate_effect, r.overtime_effect, r.variance], ['0.00', '0.00', '720.00', '720.00']);
  });

  test('the three effects always add up to the variance, rounding included', () => {
    const v = variance(
      { regHours: 33333n, regRate: 1234n, otHours: 777n, otRate: 1999n },
      { regHours: 31111n, regRate: 1201n, otHours: 999n, otRate: 1850n },
    );
    assert.equal(v.hoursEffect + v.rateEffect + v.overtimeEffect, v.total);
  });

  test('an underspend is negative', () => {
    const [r] = run([row('MAN', '2026-07', '780', '13.00')], [row('MAN', '2026-07', '800', '13.00')]).monthRows;
    assert.deepEqual([r.variance, r.variance_pct, r.hours_effect], ['-260.00', '-2.50', '-260.00']);
  });
});

describe('rows on one side only', () => {
  test('actual cost with no budget is NO_BUDGET and all of it is the hours effect', () => {
    const [r] = run([row('KWK', '2026-07', '100', '10.00')], []).monthRows;
    assert.deepEqual([r.status, r.budget, r.variance, r.hours_effect, r.rate_effect, r.variance_pct], ['NO_BUDGET', '0.00', '1000.00', '1000.00', '0.00', '']);
  });

  test('budget with no actual is NO_ACTUAL and an underspend of the whole budget', () => {
    const [r] = run([], [row('BHM', '2026-08', '600', '11.50')]).monthRows;
    assert.deepEqual([r.status, r.variance, r.hours_effect, r.variance_pct], ['NO_ACTUAL', '-6900.00', '-6900.00', '-100.00']);
  });
});

describe('percent', () => {
  test('rounds half away from zero to two places and is blank on a zero base', () => {
    assert.equal(percent(1n, 3n), '33.33');
    assert.equal(percent(-1n, 3n), '-33.33');
    assert.equal(percent(1n, 8n), '12.50');
    assert.equal(percent(5n, 0n), '');
  });
});

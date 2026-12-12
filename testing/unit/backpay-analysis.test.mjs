import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildBackpayReport, monthsBetween, trendOf } from '../../tools/analyst/backpay-analysis.mjs';

let n = 0;
const adj = (adjustedOn, over = {}) => ({
  adjustment_id: `J${++n}`, worker_id: 'W1', pay_run_id: 'R1', closed_on: '2026-07-31', adjusted_on: adjustedOn,
  cause: 'late timesheet', amount: '100.00', ...over,
});
const report = (adjustments) => buildBackpayReport({ adjustments });

describe('what counts as retroactive', () => {
  test('only adjustments made after the run closed', () => {
    const r = report([adj('2026-08-05'), adj('2026-07-31'), adj('2026-07-20')]);
    assert.equal(r.byCause[0].adjustments, 1);
    assert.equal(r.excluded, 2);
  });

  test('a report with nothing retroactive is empty, not an error', () => {
    assert.deepEqual(report([adj('2026-07-31')]), { byCause: [], byMonth: [], byCauseMonth: [], excluded: 1, trend: 'NOT_ENOUGH_MONTHS' });
  });
});

describe('by cause', () => {
  test('separates back pay from clawbacks and nets them', () => {
    const { byCause } = report([adj('2026-08-05'), adj('2026-08-06', { amount: '50.50' }), adj('2026-08-07', { amount: '-30.00' })]);
    assert.deepEqual(
      [byCause[0].back_pay, byCause[0].clawbacks, byCause[0].net_amount],
      ['150.50', '-30.00', '120.50'],
    );
  });

  test('the average days after close is to two places', () => {
    const { byCause } = report([adj('2026-08-05'), adj('2026-08-10')]); // 5 and 10 days
    assert.equal(byCause[0].avg_days_after_close, '7.50');
  });

  test('causes are ranked by the money they moved, either way', () => {
    const { byCause } = report([
      adj('2026-08-05', { cause: 'small', amount: '10.00' }), adj('2026-08-05', { cause: 'clawback', amount: '-500.00' }),
      adj('2026-08-05', { cause: 'big', amount: '200.00' }),
    ]);
    assert.deepEqual(byCause.map((c) => c.cause), ['clawback', 'big', 'small']);
  });

  test('a blank cause is reported as unspecified', () => {
    assert.equal(report([adj('2026-08-05', { cause: '' })]).byCause[0].cause, 'unspecified');
  });
});

describe('by month', () => {
  test('months run unbroken and a month with nothing counts as zero', () => {
    const { byMonth } = report([adj('2026-08-05'), adj('2026-10-05')]);
    assert.deepEqual(byMonth.map((m) => [m.month, m.adjustments, m.change_adjustments]), [
      ['2026-08', 1, ''], ['2026-09', 0, '-1'], ['2026-10', 1, '1'],
    ]);
  });

  test('monthsBetween crosses a year end', () => {
    assert.deepEqual(monthsBetween('2026-11', '2027-02'), ['2026-11', '2026-12', '2027-01', '2027-02']);
  });
});

describe('trend', () => {
  test('compares the last half of the months with the first', () => {
    assert.equal(trendOf([5, 4, 2, 1]), 'FALLING');
    assert.equal(trendOf([1, 2, 4, 5]), 'RISING');
    assert.equal(trendOf([3, 9, 3]), 'FLAT');
    assert.equal(trendOf([3]), 'NOT_ENOUGH_MONTHS');
  });
});

describe('the cause by month grid', () => {
  test('has a row for every cause in every month, zero included', () => {
    const { byCauseMonth } = report([adj('2026-08-05'), adj('2026-09-05', { cause: 'rate change' })]);
    assert.deepEqual(byCauseMonth.map((r) => `${r.cause}/${r.month}/${r.adjustments}`), [
      'late timesheet/2026-08/1', 'late timesheet/2026-09/0', 'rate change/2026-08/0', 'rate change/2026-09/1',
    ]);
  });

  test('each cause has its own trend', () => {
    const rows = [
      adj('2026-08-05'), adj('2026-08-06'), adj('2026-09-05'),
      adj('2026-08-05', { cause: 'rate change' }), adj('2026-09-05', { cause: 'rate change' }), adj('2026-09-06', { cause: 'rate change' }),
    ];
    const trends = Object.fromEntries(report(rows).byCause.map((c) => [c.cause, c.trend]));
    assert.deepEqual(trends, { 'late timesheet': 'FALLING', 'rate change': 'RISING' });
  });
});

describe('bad input', () => {
  test('a closing date that is not a date', () => {
    assert.throws(() => report([adj('2026-08-05', { closed_on: '31 July' })]), /closed_on "31 July"/);
  });

  test('an adjusted date that is not a date', () => {
    assert.throws(() => report([adj('05/08/2026')]), /adjusted_on "05\/08\/2026"/);
  });

  test('an amount with more than two places', () => {
    assert.throws(() => report([adj('2026-08-05', { amount: '1.005' })]), /at most 2 places/);
  });
});

describe('workers affected', () => {
  test('counts each worker once however many times they were adjusted', () => {
    const { byCause } = report([
      adj('2026-08-05'), adj('2026-08-12'), adj('2026-08-19'), adj('2026-08-20', { worker_id: 'W2' }),
    ]);
    assert.deepEqual([byCause[0].adjustments, byCause[0].workers], [4, 2]);
  });

  test('the same worker under two causes is one worker under each', () => {
    const { byCause } = report([adj('2026-08-05'), adj('2026-08-05', { cause: 'rate change' })]);
    assert.deepEqual(byCause.map((c) => c.workers), [1, 1]);
  });

  test('the month row counts distinct workers too', () => {
    const { byMonth } = report([adj('2026-08-05'), adj('2026-08-12')]);
    assert.equal(byMonth[0].workers, 1);
  });
});

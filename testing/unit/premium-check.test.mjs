import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { checkPremiums, premiumDay, expectedPay, parseMultiplier } from '../../tools/analyst/premium-check.mjs';

// 2026-08-29 is a Saturday, 08-30 a Sunday, 08-31 a Monday, 09-01 a Tuesday.
const HOLIDAYS = [{ date: '2026-08-31' }];
const shift = (id, date, paid, hours = '8.00', rate = '12.00') =>
  ({ shift_id: id, worker_id: 'W1', date, hours, base_rate: rate, amount_paid: paid });

const check = (shifts, over = {}) =>
  checkPremiums({ shifts, holidays: HOLIDAYS, weekendMultiplier: '1.5', holidayMultiplier: '2', ...over });

describe('premium day', () => {
  test('a holiday, a weekend and a weekday are told apart', () => {
    const set = new Set(['2026-08-31']);
    assert.equal(premiumDay('2026-08-31', set), 'HOLIDAY');
    assert.equal(premiumDay('2026-08-29', set), 'WEEKEND');
    assert.equal(premiumDay('2026-08-30', set), 'WEEKEND');
    assert.equal(premiumDay('2026-09-01', set), 'WEEKDAY');
  });
});

describe('expected pay', () => {
  test('is rate x hours x multiplier to the minor unit', () => {
    assert.equal(expectedPay(1200n, 800n, 150n), 14400n); // 12.00 x 8 x 1.5 = 144.00
    assert.equal(expectedPay(1333n, 750n, 150n), 14996n); // 13.33 x 7.5 x 1.5 = 149.9625
  });

  test('half a minor unit rounds up', () => {
    assert.equal(expectedPay(1n, 50n, 100n), 1n); // 0.01 x 0.5 = 0.005
  });
});

describe('status', () => {
  test('a weekend shift paid at 1.5 is OK', () => {
    const [r] = check([shift('S1', '2026-08-29', '144.00')]).rows;
    assert.deepEqual([r.premium_day, r.expected_pay, r.status], ['WEEKEND', '144.00', 'OK']);
  });

  test('a holiday shift paid at the weekend rate is underpaid by the difference', () => {
    const [r] = check([shift('S1', '2026-08-31', '144.00')]).rows;
    assert.deepEqual([r.premium_day, r.expected_pay, r.difference, r.status], ['HOLIDAY', '192.00', '-48.00', 'UNDERPAID']);
  });

  test('a weekday shift paid a premium is overpaid', () => {
    const [r] = check([shift('S1', '2026-09-01', '144.00')]).rows;
    assert.deepEqual([r.premium_day, r.difference, r.status], ['WEEKDAY', '48.00', 'OVERPAID']);
  });
});

describe('summary', () => {
  test('underpaid and overpaid values are totalled separately, as positive amounts', () => {
    const { summary } = check([
      shift('S1', '2026-08-31', '144.00'), shift('S2', '2026-08-30', '90.00', '6.00', '15.00'),
      shift('S3', '2026-09-01', '144.00'), shift('S4', '2026-09-01', '96.00'),
    ]);
    const all = summary.find((s) => s.premium_day === 'ALL');
    assert.deepEqual(all, { premium_day: 'ALL', shifts: 4, ok: 1, underpaid: 2, overpaid: 1, underpaid_value: '93.00', overpaid_value: '48.00' });
    assert.deepEqual(summary.map((s) => s.premium_day), ['HOLIDAY', 'WEEKEND', 'WEEKDAY', 'ALL']);
  });
});

describe('multipliers', () => {
  test('have no default', () => {
    assert.throws(() => checkPremiums({ shifts: [], holidays: [], holidayMultiplier: '2' }), /weekendMultiplier is required/);
    assert.throws(() => checkPremiums({ shifts: [], holidays: [], weekendMultiplier: '1.5' }), /holidayMultiplier is required/);
  });

  test('may not be below 1.00', () => {
    assert.throws(() => parseMultiplier('0.5', 'weekendMultiplier'), /below 1\.00/);
  });
});

describe('tolerance', () => {
  test('a difference within the tolerance is OK, one beyond it is not', () => {
    assert.equal(check([shift('S1', '2026-09-01', '96.01')], { tolerance: '0.01' }).rows[0].status, 'OK');
    assert.equal(check([shift('S1', '2026-09-01', '96.02')], { tolerance: '0.01' }).rows[0].status, 'OVERPAID');
    assert.equal(check([shift('S1', '2026-09-01', '95.98')], { tolerance: '0.01' }).rows[0].status, 'UNDERPAID');
  });

  test('is exact when none is given', () => {
    assert.equal(check([shift('S1', '2026-09-01', '96.01')]).rows[0].status, 'OVERPAID');
  });

  test('may not be negative', () => {
    assert.throws(() => check([], { tolerance: '-0.01' }), /tolerance must not be negative/);
  });
});

describe('bad input', () => {
  test('a shift date that is not a date', () => {
    assert.throws(() => check([shift('S1', '29/08/2026', '1.00')]), /not a date/);
  });

  test('a holiday that is not a date', () => {
    assert.throws(() => check([], { holidays: [{ date: 'Christmas' }] }), /holiday date "Christmas"/);
  });

  test('an amount with more than two places', () => {
    assert.throws(() => check([shift('S1', '2026-09-01', '96.001')]), /at most 2 places/);
  });
});

describe('a holiday on a weekend', () => {
  test('takes the holiday multiplier, not the weekend one and not both', () => {
    const [r] = check([shift('S1', '2026-08-29', '192.00')], { holidays: [{ date: '2026-08-29' }] }).rows;
    assert.deepEqual([r.premium_day, r.multiplier, r.expected_pay, r.status], ['HOLIDAY', '2.00', '192.00', 'OK']);
  });
});

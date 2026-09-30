import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { checkDeductions, deductibleMinutes, lateAmount } from '../../tools/analyst/deduction-check.mjs';

const RATES = [{ worker_id: 'W1', hourly_rate: '12.00', daily_hours: '8.00' }];
const present = (date, actual, worker = 'W1') => ({ worker_id: worker, date, status: 'present', scheduled_start: '09:00', actual_start: actual });
const leave = (date, worker = 'W1') => ({ worker_id: worker, date, status: 'unpaid_leave', scheduled_start: '09:00', actual_start: '' });
const took = (date, type, amount, worker = 'W1') => ({ worker_id: worker, date, deduction_type: type, amount });

const check = (attendance, applied, opts = {}) =>
  checkDeductions({ attendance, rates: RATES, applied, graceMinutes: 5, lateBasis: 'full', ...opts }).rows;

describe('late deductions', () => {
  test('a late arrival beyond the grace is deducted from the first minute on the full basis', () => {
    const [r] = check([present('2026-09-08', '09:20')], [took('2026-09-08', 'late', '4.00')]);
    assert.equal(r.expected, '4.00'); // 12.00 x 20 / 60
    assert.equal(r.status, 'OK');
    assert.equal(r.late_minutes, '20');
  });

  test('on the excess basis only the minutes beyond the grace are deducted', () => {
    const [r] = check([present('2026-09-08', '09:20')], [took('2026-09-08', 'late', '3.00')], { lateBasis: 'excess' });
    assert.equal(r.expected, '3.00'); // 12.00 x 15 / 60
    assert.equal(r.status, 'OK');
  });

  test('arriving early or on time deducts nothing and produces no row', () => {
    assert.deepEqual(check([present('2026-09-08', '08:55'), present('2026-09-09', '09:00')], []), []);
  });

  test('the amount rounds half up to the minor unit', () => {
    assert.equal(lateAmount(1250n, 1), 21n); // 12.50 / 60 = 0.2083 -> 0.21
    assert.equal(lateAmount(1200n, 1), 20n); // 0.20
    assert.equal(lateAmount(100n, 3), 5n); // 0.05
  });
});

describe('unpaid leave', () => {
  test('is the hourly rate times the daily hours', () => {
    const [r] = check([leave('2026-09-09')], [took('2026-09-09', 'unpaid_leave', '96.00')]);
    assert.equal(r.expected, '96.00');
    assert.equal(r.status, 'OK');
  });
});

describe('differences and their causes', () => {
  test('a missing deduction is reported with nothing applied', () => {
    const [r] = check([present('2026-09-10', '09:15')], []);
    assert.deepEqual([r.status, r.expected, r.applied, r.difference], ['MISSING_DEDUCTION', '3.00', '0.00', '-3.00']);
  });

  test('a deduction for lateness inside the grace is unexpected', () => {
    const [r] = check([present('2026-09-07', '09:03')], [took('2026-09-07', 'late', '0.60')]);
    assert.equal(r.status, 'UNEXPECTED_DEDUCTION');
    assert.equal(r.cause, 'late within the grace period');
  });

  test('unpaid leave deducted twice is recognised', () => {
    const [r] = check([leave('2026-09-09')], [took('2026-09-09', 'unpaid_leave', '96.00'), took('2026-09-09', 'unpaid_leave', '96.00')]);
    assert.equal(r.status, 'AMOUNT_DIFFERS');
    assert.equal(r.cause, 'deducted twice');
  });

  test('the other late basis is named when it explains the amount', () => {
    const [r] = check([present('2026-09-10', '09:30')], [took('2026-09-10', 'late', '5.00')]);
    assert.equal(r.status, 'AMOUNT_DIFFERS'); // full basis is 6.00; 25 minutes beyond grace is 5.00
    assert.equal(r.cause, 'late basis "excess" used');
  });
});

describe('summary', () => {
  test('totals expected and applied by type and nets the difference', () => {
    const { summary } = checkDeductions({
      attendance: [present('2026-09-08', '09:20'), leave('2026-09-09')],
      rates: RATES,
      applied: [took('2026-09-08', 'late', '4.00'), took('2026-09-09', 'unpaid_leave', '192.00')],
      graceMinutes: 5,
      lateBasis: 'full',
    });
    assert.deepEqual(summary, [
      { deduction_type: 'late', checked: 1, differences: 0, expected_total: '4.00', applied_total: '4.00', net_difference: '0.00' },
      { deduction_type: 'unpaid_leave', checked: 1, differences: 1, expected_total: '96.00', applied_total: '192.00', net_difference: '96.00' },
    ]);
  });
});

describe('inputs that stop the run', () => {
  test('the grace period has no default', () => {
    assert.throws(() => checkDeductions({ attendance: [], rates: RATES, applied: [], lateBasis: 'full' }), /graceMinutes is required/);
  });

  test('the late basis has no default', () => {
    assert.throws(() => checkDeductions({ attendance: [], rates: RATES, applied: [], graceMinutes: 5 }), /lateBasis is required/);
  });

  test('a worker with no rate', () => {
    assert.throws(() => check([present('2026-09-08', '09:20', 'W9')], []), /worker W9/);
  });

  test('an attendance status the tool does not know', () => {
    assert.throws(() => check([{ ...leave('2026-09-09'), status: 'sick' }], []), /status "sick"/);
  });

  test('a deduction type the tool does not know', () => {
    assert.throws(() => check([], [took('2026-09-09', 'fine', '5.00')]), /deduction_type "fine"/);
  });

  test('a deduction with no attendance record is unexpected and says so', () => {
    const [r] = check([], [took('2026-09-09', 'late', '5.00')]);
    assert.equal(r.status, 'UNEXPECTED_DEDUCTION');
    assert.equal(r.cause, 'no attendance record for that day');
  });
});

describe('the grace boundary', () => {
  test('arriving exactly on the grace is not deducted, one minute more is', () => {
    assert.equal(deductibleMinutes(5, 5, 'full'), 0);
    assert.equal(deductibleMinutes(6, 5, 'full'), 6);
    assert.equal(deductibleMinutes(6, 5, 'excess'), 1);
  });

  test('a five minute lateness with a five minute grace expects no deduction', () => {
    assert.deepEqual(check([present('2026-09-08', '09:05')], []), []);
  });
});

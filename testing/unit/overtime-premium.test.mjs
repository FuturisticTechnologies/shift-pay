import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildOvertimeReport, parsePeriods, direction } from '../../tools/analyst/overtime-premium.mjs';

// Monday 2026-09-07 is the start of the week used unless a date is given.
const row = (employee, manager, type, hours, date = '2026-09-08') =>
  ({ employee_id: employee, manager_id: manager, date, hours_type: type, hours });

const PERIODS = [
  { period_id: 'P1', start: '2026-09-07', end: '2026-09-20' },
  { period_id: 'P2', start: '2026-09-21', end: '2026-10-04' },
];

const run = (hours, threshold = '8', extra = {}) =>
  buildOvertimeReport({ hours, periods: PERIODS, threshold, ...extra });

describe('weekly totals by manager', () => {
  test('overtime and premium are totalled per manager and week; regular is not reported', () => {
    const r = run([
      row('E1', 'M1', 'regular', '40'), row('E1', 'M1', 'overtime', '3.5'),
      row('E2', 'M1', 'premium', '2'), row('E2', 'M1', 'overtime', '1.25'),
    ]);
    assert.deepEqual(r.weeks, [{
      manager_id: 'M1', week_start: '2026-09-07', employees: 2, overtime_hours: '4.75',
      premium_hours: '2.00', extra_hours: '6.75', flagged_employees: 0, status: 'OK',
    }]);
  });

  test('a different week or manager is a separate row', () => {
    const r = run([
      row('E1', 'M1', 'overtime', '1'), row('E1', 'M1', 'overtime', '1', '2026-09-15'),
      row('E2', 'M2', 'overtime', '1'),
    ]);
    assert.deepEqual(r.weeks.map((w) => `${w.manager_id} ${w.week_start}`),
      ['M1 2026-09-07', 'M1 2026-09-14', 'M2 2026-09-07']);
  });

  test('a Sunday belongs to the week that began on the Monday before it', () => {
    const r = run([row('E1', 'M1', 'premium', '4', '2026-09-13')]);
    assert.equal(r.weeks[0].week_start, '2026-09-07');
  });

  test('hours are summed in hundredths, so decimals do not drift', () => {
    const r = run(Array.from({ length: 10 }, () => row('E1', 'M1', 'overtime', '0.10')));
    assert.equal(r.weeks[0].overtime_hours, '1.00');
  });
});

describe('threshold', () => {
  test('a week above the threshold is flagged, overtime and premium counted together', () => {
    const r = run([row('E1', 'M1', 'overtime', '5'), row('E1', 'M1', 'premium', '4.5')]);
    assert.deepEqual(r.flagged, [{
      manager_id: 'M1', week_start: '2026-09-07', employee_id: 'E1', overtime_hours: '5.00',
      premium_hours: '4.50', extra_hours: '9.50', over_threshold_by: '1.50',
    }]);
    assert.equal(r.weeks[0].status, 'FLAGGED');
    assert.equal(r.weeks[0].flagged_employees, 1);
  });

  test('exactly on the threshold is not flagged', () => {
    const r = run([row('E1', 'M1', 'overtime', '8')]);
    assert.equal(r.flagged.length, 0);
    assert.equal(r.weeks[0].status, 'OK');
  });

  test('the threshold is per employee, not per manager', () => {
    // Two employees at 5h each: 10h for the manager, but neither is above 8h.
    const r = run([row('E1', 'M1', 'overtime', '5'), row('E2', 'M1', 'overtime', '5')]);
    assert.equal(r.flagged.length, 0);
    assert.equal(r.weeks[0].extra_hours, '10.00');
  });

  test('hours on different days of one week add up before the check', () => {
    const r = run([row('E1', 'M1', 'overtime', '5', '2026-09-08'), row('E1', 'M1', 'overtime', '4', '2026-09-11')]);
    assert.equal(r.flagged.length, 1);
  });

  test('the same employee in two weeks is checked in each week on its own', () => {
    const r = run([row('E1', 'M1', 'overtime', '5'), row('E1', 'M1', 'overtime', '5', '2026-09-15')]);
    assert.equal(r.flagged.length, 0);
  });

  test('the threshold is required and is not defaulted', () => {
    // null, not undefined: undefined would pick up run()'s own default of '8'.
    assert.throws(() => run([row('E1', 'M1', 'overtime', '1')], null), /--threshold is required/);
    assert.throws(() => run([row('E1', 'M1', 'overtime', '1')], ''), /--threshold is required/);
  });

  test('a negative or non-numeric threshold stops the run', () => {
    assert.throws(() => run([], '-1'), /negative/);
    assert.throws(() => run([], 'eight'), /not a decimal/);
  });
});

describe('input checks', () => {
  test('an unknown hours_type stops the run rather than counting as regular', () => {
    assert.throws(() => run([row('E1', 'M1', 'double-time', '2')]), /hours_type "double-time"/);
  });

  test('negative hours, a bad date and a blank manager are refused', () => {
    assert.throws(() => run([row('E1', 'M1', 'overtime', '-2')]), /negative/);
    assert.throws(() => run([row('E1', 'M1', 'overtime', '2', '08/09/2026')]), /not YYYY-MM-DD/);
    assert.throws(() => run([row('E1', 'M1', 'overtime', '2', '2026-02-30')]), /not YYYY-MM-DD/);
    assert.throws(() => run([row('E1', '', 'overtime', '2')]), /manager_id is blank/);
  });

  test('overlapping or reversed pay periods are refused', () => {
    assert.throws(() => parsePeriods([
      { period_id: 'A', start: '2026-09-01', end: '2026-09-14' },
      { period_id: 'B', start: '2026-09-14', end: '2026-09-27' },
    ]), /overlap/);
    assert.throws(() => parsePeriods([{ period_id: 'A', start: '2026-09-14', end: '2026-09-01' }]), /ends before/);
  });

  test('--last-periods must be a whole number of at least 1', () => {
    assert.throws(() => parsePeriods(PERIODS, 0), /whole number/);
    assert.throws(() => parsePeriods(PERIODS, 2.5), /whole number/);
  });
});

describe('trend over pay periods', () => {
  const hours = [
    row('E1', 'M1', 'overtime', '2', '2026-09-08'), row('E1', 'M1', 'premium', '1', '2026-09-13'),
    row('E1', 'M1', 'overtime', '6', '2026-09-22'),
    row('E2', 'M2', 'overtime', '1', '2026-09-22'),
  ];

  test('extra hours are grouped into the pay period the date falls in, with the change', () => {
    const r = run(hours);
    const m1 = r.trend.filter((t) => t.manager_id === 'M1');
    assert.deepEqual(m1.map((t) => [t.period_id, t.extra_hours, t.change_hours]),
      [['P1', '3.00', ''], ['P2', '6.00', '3.00']]);
  });

  test('a manager with no hours in a period still has a row of zero for it', () => {
    const r = run(hours);
    const m2 = r.trend.filter((t) => t.manager_id === 'M2');
    assert.deepEqual(m2.map((t) => [t.period_id, t.extra_hours, t.change_hours]),
      [['P1', '0.00', ''], ['P2', '1.00', '1.00']]);
  });

  test('period boundaries are inclusive of both dates', () => {
    const r = run([row('E1', 'M1', 'overtime', '1', '2026-09-20'), row('E1', 'M1', 'overtime', '2', '2026-09-21')]);
    assert.deepEqual(r.trend.map((t) => t.extra_hours), ['1.00', '2.00']);
  });

  test('only the last --last-periods periods are shown', () => {
    const r = run(hours, '8', { lastPeriods: 1 });
    assert.deepEqual([...new Set(r.trend.map((t) => t.period_id))], ['P2']);
  });

  test('hours outside every pay period are in the weekly rows, left out of the trend and counted', () => {
    const r = run([row('E1', 'M1', 'overtime', '3', '2026-12-01')]);
    assert.equal(r.weeks.length, 1);
    assert.equal(r.outsidePeriods, 1);
    assert.deepEqual(r.trend.map((t) => t.extra_hours), ['0.00', '0.00']);
  });

  test('regular hours never reach the trend', () => {
    const r = run([row('E1', 'M1', 'regular', '40')]);
    assert.deepEqual(r.trend.map((t) => t.extra_hours), ['0.00', '0.00']);
  });
});

describe('direction', () => {
  const h = (...n) => n.map((x) => BigInt(x * 100));

  test('last half above the first half is rising, below is falling, level is flat', () => {
    assert.equal(direction(h(1, 1, 4, 4)), 'RISING');
    assert.equal(direction(h(4, 4, 1, 1)), 'FALLING');
    assert.equal(direction(h(2, 3, 3, 2)), 'FLAT');
  });

  test('an odd middle period is left out', () => {
    assert.equal(direction(h(1, 99, 2)), 'RISING');
  });

  test('fewer than two periods is not enough to call a direction', () => {
    assert.equal(direction(h(5)), 'NOT_ENOUGH_PERIODS');
    assert.equal(direction([]), 'NOT_ENOUGH_PERIODS');
  });

  test('the report carries a direction per manager and one for all of them', () => {
    const r = run([
      row('E1', 'M1', 'overtime', '1', '2026-09-08'), row('E1', 'M1', 'overtime', '5', '2026-09-22'),
      row('E2', 'M2', 'overtime', '5', '2026-09-08'), row('E2', 'M2', 'overtime', '1', '2026-09-22'),
    ]);
    assert.deepEqual(r.directions.map((d) => [d.manager_id, d.direction]),
      [['M1', 'RISING'], ['M2', 'FALLING'], ['ALL', 'FLAT']]);
  });
});

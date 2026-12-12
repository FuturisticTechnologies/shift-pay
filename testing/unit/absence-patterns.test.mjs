import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildAbsenceReport, weekdayOf } from '../../tools/analyst/absence-patterns.mjs';

let n = 0;
// 2026-08-03 is a Monday.
const absence = (date, over = {}) => ({
  absence_id: `A${++n}`, worker_id: 'W1', site: 'LDN', date, absence_type: 'sick', paid_amount: '60.00', ...over,
});
const report = (absences, over = {}) => buildAbsenceReport({ absences, flagSharePct: '55', minDays: '3', ...over });

describe('weekday', () => {
  test('is worked out from the date, Monday first', () => {
    assert.deepEqual(['2026-08-03', '2026-08-07', '2026-08-08', '2026-08-09'].map(weekdayOf), ['Mon', 'Fri', 'Sat', 'Sun']);
  });
});

describe('by weekday', () => {
  test('gives every weekday for a site, with the share of its sick days', () => {
    const { weekdayRows } = report([absence('2026-08-03'), absence('2026-08-10'), absence('2026-08-05'), absence('2026-08-07')]);
    assert.deepEqual(weekdayRows.map((r) => `${r.weekday}:${r.sick_days}:${r.share_pct}`), [
      'Mon:2:50.00', 'Tue:0:0.00', 'Wed:1:25.00', 'Thu:0:0.00', 'Fri:1:25.00', 'Sat:0:0.00', 'Sun:0:0.00',
    ]);
  });

  test('other absence is not a sick day', () => {
    const { weekdayRows } = report([absence('2026-08-03'), absence('2026-08-04', { absence_type: 'other' })]);
    assert.equal(weekdayRows.find((r) => r.weekday === 'Tue').sick_days, 0);
  });
});

describe('by month', () => {
  test('counts sick and other days and the paid sickness cost, with an ALL row', () => {
    const { monthRows } = report([
      absence('2026-08-03'), absence('2026-08-10', { paid_amount: '30.50' }), absence('2026-08-11', { absence_type: 'other', paid_amount: '0.00' }),
      absence('2026-09-01'),
    ]);
    assert.deepEqual(monthRows, [
      { site: 'LDN', month: '2026-08', sick_days: 2, other_absence_days: 1, paid_sickness_cost: '90.50' },
      { site: 'LDN', month: '2026-09', sick_days: 1, other_absence_days: 0, paid_sickness_cost: '60.00' },
      { site: 'ALL', month: 'ALL', sick_days: 3, other_absence_days: 1, paid_sickness_cost: '150.50' },
    ]);
  });

  test('the cost of other absence is not sickness cost', () => {
    const { monthRows } = report([absence('2026-08-03', { absence_type: 'other', paid_amount: '99.00' })]);
    assert.equal(monthRows[0].paid_sickness_cost, '0.00');
  });
});

describe('flags', () => {
  const mondays = ['2026-08-03', '2026-08-10', '2026-08-17'].map((d) => absence(d));

  test('a site with most of its sick days on a Monday or Friday is flagged', () => {
    const { flags } = report([...mondays, absence('2026-08-05', { worker_id: 'W2' })]);
    assert.deepEqual(flags.find((f) => f.level === 'SITE'), {
      level: 'SITE', id: 'LDN', sick_days: 4, monday_friday_days: 3, share_pct: '75.00', reason: '75.00% of sick days fall on a Monday or Friday',
    });
  });

  test('a worker with enough Monday or Friday sick days is flagged', () => {
    const { flags } = report([...mondays, absence('2026-08-05', { worker_id: 'W2' })]);
    assert.deepEqual(flags.filter((f) => f.level === 'WORKER').map((f) => f.id), ['W1']);
  });

  test('too few sick days raises no flag however extreme the share', () => {
    assert.deepEqual(report([absence('2026-08-03'), absence('2026-08-10')]).flags, []);
  });

  test('a site below the share is not flagged', () => {
    const { flags } = report([absence('2026-08-03'), absence('2026-08-04'), absence('2026-08-05'), absence('2026-08-06')]);
    assert.deepEqual(flags.filter((f) => f.level === 'SITE'), []);
  });
});

describe('thresholds have no default', () => {
  test('the flag share is required', () => {
    assert.throws(() => buildAbsenceReport({ absences: [], minDays: '3' }), /flagSharePct is required/);
  });

  test('the minimum days is required', () => {
    assert.throws(() => buildAbsenceReport({ absences: [], flagSharePct: '55' }), /minDays is required/);
  });

  test('the share must be between 1 and 100 and the days at least 1', () => {
    assert.throws(() => report([], { flagSharePct: '101' }), /from 1 to 100/);
    assert.throws(() => report([], { minDays: '0' }), /from 1 up/);
    assert.throws(() => report([], { minDays: '2.5' }), /whole number/);
  });
});

describe('bad input', () => {
  test('an absence type that is neither sick nor other', () => {
    assert.throws(() => report([absence('2026-08-03', { absence_type: 'holiday' })]), /absence_type "holiday"/);
  });

  test('a date that is not a date', () => {
    assert.throws(() => report([absence('3 Aug 2026')]), /not a date/);
  });

  test('an amount with more than two places', () => {
    assert.throws(() => report([absence('2026-08-03', { paid_amount: '60.001' })]), /at most 2 places/);
  });

  test('a blank paid amount counts as nothing paid', () => {
    assert.equal(report([absence('2026-08-03', { paid_amount: '' })]).monthRows[0].paid_sickness_cost, '0.00');
  });
});

describe('an absence recorded twice', () => {
  test('is counted once, and its pay is not doubled', () => {
    const { monthRows } = report([absence('2026-08-03'), absence('2026-08-03')]);
    assert.deepEqual([monthRows[0].sick_days, monthRows[0].paid_sickness_cost], [1, '60.00']);
  });

  test('a sick day and an other absence on the same date are two different absences', () => {
    const { monthRows } = report([absence('2026-08-03'), absence('2026-08-03', { absence_type: 'other' })]);
    assert.deepEqual([monthRows[0].sick_days, monthRows[0].other_absence_days], [1, 1]);
  });

  test('the same date for two workers is two absences', () => {
    assert.equal(report([absence('2026-08-03'), absence('2026-08-03', { worker_id: 'W2' })]).monthRows[0].sick_days, 2);
  });
});

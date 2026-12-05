import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, buildReport, weekStart, isWorkingDay, toCsv } from '../../tools/analyst/unlogged-days.mjs';

// Fixture week: Mon 2026-01-05 .. Sun 2026-01-11. Wed 2026-01-07 is a holiday in
// most cases, so the working days are Mon 5, Tue 6, Thu 8 and Fri 9.
const WEEK = { periodStart: '2026-01-05', periodEnd: '2026-01-11', cutOff: '2026-01-11' };
const HOLIDAY = [{ date: '2026-01-07' }];

const EMPLOYEES = [
  { user_id: 'A', employee_name: 'Ana', manager_id: 'M1', manager_name: 'Mona', active: 'true' },
  { user_id: 'B', employee_name: 'Ben', manager_id: 'M1', manager_name: 'Mona', active: 'true' },
  { user_id: 'C', employee_name: 'Cara', manager_id: '', manager_name: '', active: 'true' },
  { user_id: 'D', employee_name: 'Dev', manager_id: 'M1', manager_name: 'Mona', active: 'false' },
];

const LOGGED = [
  ...['2026-01-05', '2026-01-06', '2026-01-08', '2026-01-09'].map((date) => ({ user_id: 'A', date })),
  { user_id: 'B', date: '2026-01-05' },
];

describe('parseCsv', () => {
  test('handles a BOM, CRLF line endings, quoted commas and escaped quotes', () => {
    const text = '﻿user_id,employee_name\r\nA,"Smith, Ana"\r\nB,"say ""hi"""\r\n';
    assert.deepEqual(parseCsv(text), [
      { user_id: 'A', employee_name: 'Smith, Ana' },
      { user_id: 'B', employee_name: 'say "hi"' },
    ]);
  });

  test('skips blank lines', () => {
    assert.equal(parseCsv('a,b\n1,2\n\n\n').length, 1);
  });
});

describe('calendar rules', () => {
  test('weekStart maps a Sunday to the Monday before it', () => {
    assert.equal(weekStart('2026-01-11'), '2026-01-05');
    assert.equal(weekStart('2026-01-05'), '2026-01-05');
  });

  test('weekends and holidays are not working days', () => {
    const holidays = new Set(['2026-01-07']);
    assert.equal(isWorkingDay('2026-01-10', holidays), false); // Saturday
    assert.equal(isWorkingDay('2026-01-07', holidays), false); // holiday
    assert.equal(isWorkingDay('2026-01-08', holidays), true);
  });
});

describe('buildReport', () => {
  test('counts unlogged working days per manager, skipping logged days, weekends and holidays', () => {
    const r = buildReport({ employees: EMPLOYEES, submissions: LOGGED, holidays: HOLIDAY, ...WEEK });
    const m1 = r.managers.find((m) => m.manager_id === 'M1');
    // Ana logged all four working days; Ben logged only Monday, so 6, 8 and 9 are unlogged.
    // Dev is inactive and must not appear in the count.
    assert.equal(m1.employees, 2);
    assert.equal(m1.employees_with_unlogged, 1);
    assert.equal(m1.unlogged_days, 3);
  });

  test('an employee with no manager is reported under UNASSIGNED, not dropped', () => {
    const r = buildReport({ employees: EMPLOYEES, submissions: LOGGED, holidays: HOLIDAY, ...WEEK });
    const u = r.managers.find((m) => m.manager_id === 'UNASSIGNED');
    assert.equal(u.manager_name, 'Unassigned');
    assert.equal(u.employees, 1);
    assert.equal(u.unlogged_days, 4); // Cara logged nothing: 5, 6, 8, 9
  });

  test('days after the cut-off are not counted', () => {
    const r = buildReport({
      employees: EMPLOYEES, submissions: LOGGED, holidays: HOLIDAY,
      periodStart: '2026-01-05', periodEnd: '2026-01-11', cutOff: '2026-01-06',
    });
    assert.equal(r.managers.find((m) => m.manager_id === 'M1').unlogged_days, 1); // Ben, 6 only
    assert.equal(r.managers.find((m) => m.manager_id === 'UNASSIGNED').unlogged_days, 2); // 5 and 6
    assert.equal(r.lastDay, '2026-01-06');
  });

  test('weekly counts put an employee in each week that has an unlogged day', () => {
    const r = buildReport({
      employees: [{ user_id: 'B', manager_id: 'M1', manager_name: 'Mona', active: 'true' }],
      submissions: [],
      holidays: [],
      periodStart: '2026-01-05', periodEnd: '2026-01-18', cutOff: '2026-01-18',
    });
    const weeks = r.weeks.map((w) => [w.week_start, w.employees_with_unlogged]);
    assert.deepEqual(weeks, [['2026-01-05', 1], ['2026-01-12', 1]]);
  });

  test('change since last reminder is blank without a previous run', () => {
    const r = buildReport({ employees: EMPLOYEES, submissions: LOGGED, holidays: HOLIDAY, ...WEEK });
    const m1 = r.managers.find((m) => m.manager_id === 'M1');
    assert.equal(m1.previous_employees_with_unlogged, null);
    assert.equal(m1.change_since_last_reminder, '');
  });

  test('change since last reminder is current minus the previous snapshot', () => {
    const r = buildReport({
      employees: EMPLOYEES, submissions: LOGGED, holidays: HOLIDAY, ...WEEK,
      previous: [{ manager_id: 'M1', employees_with_unlogged: '3' }],
    });
    const m1 = r.managers.find((m) => m.manager_id === 'M1');
    assert.equal(m1.previous_employees_with_unlogged, 3);
    assert.equal(m1.change_since_last_reminder, -2);
  });

  test('rejects impossible dates and an empty window before the cut-off', () => {
    assert.throws(() => buildReport({ employees: [], periodStart: '2026-02-30', periodEnd: '2026-03-01', cutOff: '2026-03-01' }),
      /not a real calendar date/);
    assert.throws(() => buildReport({ employees: [], periodStart: '2026-01-05', periodEnd: '2026-01-11', cutOff: '2026-01-04' }),
      /cutOff is before periodStart/);
  });

  test('toCsv quotes cells that contain commas', () => {
    const csv = toCsv([{ a: 'x, y', b: 2 }], ['a', 'b']);
    assert.equal(csv, 'a,b\n"x, y",2\n');
  });
});

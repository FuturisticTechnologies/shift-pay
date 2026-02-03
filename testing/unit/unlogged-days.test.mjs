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

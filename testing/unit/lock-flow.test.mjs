import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runCalendarServer, dayRow, TABLES } from './load-calendar-server.mjs';

const USER = 'emp-1';
const OCT = { year: 2026, month: 9 }; // October

describe('Submit and Lock Flow', () => {
  test('Employee can submit an unlogged month and it creates a lock row', () => {
    // We need to have some days logged to submit, otherwise it fails.
    // October 2026 has 22 weekdays.
    const seed = {
      day: []
    };
    for (let d = 1; d <= 31; d++) {
      const date = new Date(2026, 9, d);
      if (date.getDay() !== 0 && date.getDay() !== 6) {
        seed.day.push({ sys_id: `d${d}`, u_user: USER, u_date: `2026-10-${String(d).padStart(2, '0')}`, u_shift_type: 'day' });
      }
    }

    const { errors, tables } = runCalendarServer({
      user: USER, seed,
      input: { action: 'submitMonth', ...OCT },
    });

    assert.deepEqual(errors, []);
    assert.equal(tables[TABLES.lock].length, 1);
    const lock = tables[TABLES.lock][0];
    assert.equal(lock.u_user, USER);
    assert.equal(lock.status, 'submitted');
    assert.ok(lock.u_submitted_on);
  });

  test('A submitted month is locked for editing', () => {
    const seed = {
      lock: [{ sys_id: 'ts1', u_user: USER, u_year: 2026, u_month: 10, status: 'submitted' }],
      day: [{ sys_id: 'd1', u_user: USER, u_date: '2026-10-05', u_shift_type: 'day' }],
    };

    const { errors, data } = runCalendarServer({
      user: USER, seed,
      input: { action: 'saveDay', date: '2026-10-05', shift: 'day', ...OCT },
    });

    assert.equal(data.error, 'This month is already submitted and locked.');
    assert.deepEqual(errors, ['This month is already submitted and locked.']);
  });

  test('A rejected month is open for editing', () => {
    const seed = {
      lock: [{ sys_id: 'ts1', u_user: USER, u_year: 2026, u_month: 10, status: 'rejected' }],
      day: [{ sys_id: 'd1', u_user: USER, u_date: '2026-10-05', u_shift_type: 'day' }],
    };

    const { errors, data, tables } = runCalendarServer({
      user: USER, seed,
      input: { action: 'saveDay', date: '2026-10-05', shift: 'day', ...OCT },
    });

    assert.equal(data.error, undefined);
    assert.deepEqual(errors, []);
    // Verify it actually saved
    const rows = tables[TABLES.day].filter(r => r.u_date === '2026-10-05');
    assert.equal(rows.length, 1);
  });

  test('Resubmitting a rejected month updates the lock row to submitted', () => {
    const seed = {
      lock: [{ sys_id: 'ts1', u_user: USER, u_year: 2026, u_month: 10, status: 'rejected' }],
      day: []
    };
    // Fill the month
    for (let d = 1; d <= 31; d++) {
      const date = new Date(2026, 9, d);
      if (date.getDay() !== 0 && date.getDay() !== 6) {
        seed.day.push({ sys_id: `d${d}`, u_user: USER, u_date: `2026-10-${String(d).padStart(2, '0')}`, u_shift_type: 'day' });
      }
    }

    const { errors, tables } = runCalendarServer({
      user: USER, seed,
      input: { action: 'submitMonth', ...OCT },
    });

    assert.deepEqual(errors, []);
    assert.equal(tables[TABLES.lock].length, 1);
    assert.equal(tables[TABLES.lock][0].status, 'submitted');
  });

  test('An approved month is locked for editing', () => {
    const seed = {
      lock: [{ sys_id: 'ts1', u_user: USER, u_year: 2026, u_month: 10, status: 'approved' }],
      day: [{ sys_id: 'd1', u_user: USER, u_date: '2026-10-05', u_shift_type: 'day' }],
    };

    const { errors, data } = runCalendarServer({
      user: USER, seed,
      input: { action: 'saveDay', date: '2026-10-05', shift: 'day', ...OCT },
    });

    assert.equal(data.error, 'This month is already submitted and locked.');
    assert.deepEqual(errors, ['This month is already submitted and locked.']);
  });
});

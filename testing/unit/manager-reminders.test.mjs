import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runManagerServer, TABLES } from './load-manager-server.mjs';

/**
 * SP-289: reminders to reportees who have not submitted.
 * The fixed test clock is 2026-10-01; month index 8 is September 2026.
 */

const ME = 'manager-1';
const users = [
  { sys_id: 'late-1', manager: ME, active: true, name: 'Late One' },
  { sys_id: 'done-1', manager: ME, active: true, name: 'Done One' },
  { sys_id: 'rej-1', manager: ME, active: true, name: 'Rejected One' },
  { sys_id: 'other-1', manager: 'someone-else', active: true, name: 'Not Mine' },
];
const lock = [
  { sys_id: 'l1', u_user: 'done-1', u_year: 2026, u_month: 9, status: 'submitted' },
  { sys_id: 'l2', u_user: 'rej-1', u_year: 2026, u_month: 9, status: 'rejected' },
];

const run = (input, { remind = [], options = {} } = {}) =>
  runManagerServer({
    user: ME, options, input: { year: 2026, month: 8, ...input },
    seed: { sys_user: users, lock, remind },
  });

const row = (r, id) => r.data.rows.find((x) => x.userId === id);

describe('SP-289: who can be reminded', () => {
  test('never-submitted and rejected rows can be reminded; submitted ones cannot', () => {
    const r = run({ action: 'loadQueue' });
    assert.equal(row(r, 'late-1').canRemind, true);
    assert.equal(row(r, 'rej-1').canRemind, true);
    assert.equal(row(r, 'done-1').canRemind, false);
  });

  test('days overdue count from month end plus the window, never below zero', () => {
    assert.equal(row(run({ action: 'loadQueue' }), 'late-1').daysOverdue, 0);
    assert.equal(row(run({ action: 'loadQueue' }, { options: { submission_window_days: '0' } }), 'late-1').daysOverdue, 1);
    // August: deadline 5 Sep, so 26 days late on 1 Oct
    assert.equal(row(run({ action: 'loadQueue', month: 7 }), 'late-1').daysOverdue, 26);
  });

  test('the option switches the whole feature off', () => {
    const r = run({ action: 'loadQueue' }, { options: { enable_reminders: 'false' } });
    assert.equal(r.data.remindersEnabled, false);
    assert.equal(row(r, 'late-1').canRemind, false);
  });
});

describe('SP-289: sending', () => {
  test('a reminder writes one log row and queues one event', () => {
    const r = run({ action: 'sendReminder', userId: 'late-1' });
    assert.equal(r.data.actionError, '');
    assert.equal(r.tables[TABLES.remind].length, 1);
    assert.equal(r.tables[TABLES.remind][0].period, '2026-09');
    assert.equal(r.events.length, 1);
  });

  test('a non-reportee is refused and nothing is written', () => {
    const r = run({ action: 'sendReminder', userId: 'other-1' });
    assert.match(r.data.actionError, /own direct reportees/);
    assert.equal(r.tables[TABLES.remind].length, 0);
    assert.equal(r.events.length, 0);
  });

  test('a submitted timesheet is refused', () => {
    const r = run({ action: 'sendReminder', userId: 'done-1' });
    assert.match(r.data.actionError, /already submitted/);
    assert.equal(r.events.length, 0);
  });

  test('a second reminder the same day is refused, and shows as sent today', () => {
    const prior = [{ sys_id: 'r1', user: 'late-1', period: '2026-09', sent_by: ME, sent_on: '2026-10-01 08:00:00' }];
    const r = run({ action: 'sendReminder', userId: 'late-1' }, { remind: prior });
    assert.match(r.data.actionError, /already reminded today/);
    assert.equal(r.tables[TABLES.remind].length, 1);
    const q = run({ action: 'loadQueue' }, { remind: prior });
    assert.equal(row(q, 'late-1').remindedToday, true);
    assert.equal(row(q, 'late-1').lastReminder, '2026-10-01 08:00:00');
  });

  test('a reminder from yesterday does not block today', () => {
    const prior = [{ sys_id: 'r1', user: 'late-1', period: '2026-09', sent_by: ME, sent_on: '2026-09-30 08:00:00' }];
    const r = run({ action: 'sendReminder', userId: 'late-1' }, { remind: prior });
    assert.equal(r.data.actionError, '');
    assert.equal(r.tables[TABLES.remind].length, 2);
  });

  test('bulk reminds the eligible and summarises the refusals once', () => {
    const r = run({ action: 'bulkReminder', userIds: ['late-1', 'rej-1', 'done-1', 'other-1'] });
    assert.equal(r.events.length, 2);
    assert.match(r.data.actionError, /^2 not reminded/);
    assert.equal(r.tables[TABLES.remind].length, 2);
  });
});

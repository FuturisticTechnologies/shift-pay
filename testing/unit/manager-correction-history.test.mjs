import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runManagerServer, TABLES } from './load-manager-server.mjs';

/**
 * SP-183: correction history in the review drill-in and a correction count on
 * the queue row. Both read the existing audit table; nothing here writes.
 */

const MANAGER = 'manager-1';
const EMP = 'emp-1';

const SHIFT = (sysId, name, extra = {}) => ({
  sys_id: sysId, name, active: true, oc_role: 'none',
  allow_weekday: true, allow_weekend_holiday: false, day_category: 'regular',
  color_hex: '#336699', ...extra,
});
const CAT = [SHIFT('day', 'Day shift'), SHIFT('oncall', 'Standby', { allow_weekday: false, allow_weekend_holiday: true })];

const audit = (id, date, from, to, user = EMP) => ({
  sys_id: id, user, date, previous_shift: from, new_shift: to,
  reason: 'fix ' + id, changed_by: MANAGER, changed_on: '2026-10-20 10:00:00',
});

const seed = (rows) => ({
  cat: CAT,
  sys_user: [{ sys_id: EMP, manager: MANAGER, active: true }, { sys_id: 'emp-2', manager: MANAGER, active: true }],
  lock: [{ sys_id: 'ts-1', u_user: EMP, u_year: 2026, u_month: 10, status: 'submitted' }],
  day: [], audit: rows,
});
const run = (action, rows) =>
  runManagerServer({ user: MANAGER, seed: seed(rows),
    input: { action, userId: EMP, year: 2026, month: 9 } }).data;

describe('SP-183: correction history', () => {
  test('a change carries a weekday label such as "Fri 16"', () => {
    const d = run('loadDetail', [audit('a1', '2026-10-16', 'day', 'oncall')]);
    assert.equal(d.detail.changes[0].label, 'Fri 16');
  });

  test('corrected maps each day to its change, and only for that month', () => {
    const d = run('loadDetail', [
      audit('a1', '2026-10-16', 'day', 'oncall'),
      audit('a2', '2026-09-30', 'day', 'oncall'),
    ]);
    assert.deepEqual(Object.keys(d.detail.corrected), ['2026-10-16']);
  });

  test('a month with no corrections has an empty history', () => {
    const d = run('loadDetail', []);
    assert.equal(d.detail.changes.length, 0);
    assert.deepEqual(Object.keys(d.detail.corrected), []);
  });
});

describe('SP-183: queue row count', () => {
  test('counts this reportee\'s corrections for the month only', () => {
    const d = run('loadQueue', [
      audit('a1', '2026-10-16', 'day', 'oncall'),
      audit('a2', '2026-10-19', 'oncall', 'day'),
      audit('a3', '2026-09-30', 'day', 'oncall'),
      audit('a4', '2026-10-16', 'day', 'oncall', 'emp-2'),
    ]);
    const row = (id) => d.rows.find((r) => r.userId === id);
    assert.equal(row(EMP).correctionCount, 2);
    assert.equal(row('emp-2').correctionCount, 1);
  });

  test('no corrections is zero, not missing', () => {
    const d = run('loadQueue', []);
    assert.equal(d.rows[0].correctionCount, 0);
  });
});

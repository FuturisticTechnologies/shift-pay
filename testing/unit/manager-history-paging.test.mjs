import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runManagerServer } from './load-manager-server.mjs';

/**
 * SP-287: History tab paging, month range and decision filters.
 * The log stays scoped to approver = me whatever the filters say.
 */

const ME = 'manager-1';
const lock = (id, month, status, approver = ME) => ({
  sys_id: id, u_user: 'emp-1', u_year: 2026, u_month: month, status, approver,
  actioned_on: '2026-' + String(month).padStart(2, '0') + '-28 10:00:00',
});

const LOCKS = [
  lock('t1', 1, 'approved'), lock('t2', 2, 'rejected'), lock('t3', 3, 'approved'),
  lock('t4', 4, 'approved'), lock('t5', 5, 'rejected'),
  lock('x1', 4, 'approved', 'someone-else'),
];

const history = (input = {}, options = {}) =>
  runManagerServer({
    user: ME, options,
    seed: { sys_user: [{ sys_id: 'emp-1', manager: ME, active: true, name: 'Asha Rao' }], lock: LOCKS },
    input: { action: 'loadHistory', year: 2026, month: 9, ...input },
  }).data;

describe('SP-287: history paging and filters', () => {
  test('never includes another approver, and reports the true total', () => {
    const d = history();
    assert.equal(d.historyMeta.total, 5);
    assert.ok(d.history.every((r) => r.userId === 'emp-1'));
  });

  test('a page smaller than the total says more remain, and offset continues it', () => {
    const first = history({}, { history_limit: '2' });
    assert.equal(first.history.length, 2);
    assert.equal(first.historyMeta.total, 5);
    assert.equal(first.historyMeta.hasMore, true);
    const last = history({ offset: 4 }, { history_limit: '2' });
    assert.equal(last.history.length, 1);
    assert.equal(last.historyMeta.hasMore, false);
  });

  test('month range filters on the timesheet month, and a reversed range is swapped', () => {
    const d = history({ from: '2026-04', to: '2026-02' });
    assert.deepEqual(Array.from(d.history.map((r) => r.month)).sort(), [1, 2, 3]); // 0-indexed Feb-Apr
    assert.equal(d.historyMeta.total, 3);
  });

  test('decision filter, and junk values are ignored', () => {
    assert.equal(history({ decision: 'rejected' }).historyMeta.total, 2);
    assert.equal(history({ decision: "approved' OR 1=1" }).historyMeta.total, 5);
    assert.equal(history({ from: 'nonsense' }).historyMeta.total, 5);
  });
});

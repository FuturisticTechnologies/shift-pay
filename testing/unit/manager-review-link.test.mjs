import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runManagerServer } from './load-manager-server.mjs';

/**
 * SP-179: a ?review=<userId> link opens the drill-in through loadDetail, so the
 * link is only as safe as the server's assertReportee. A link is just a request
 * the browser makes on the manager's behalf; the server decides.
 */

const MANAGER = 'manager-1';
const MINE = 'emp-1';
const NOT_MINE = 'emp-9';

const seed = {
  sys_user: [
    { sys_id: MINE, manager: MANAGER, active: true },
    { sys_id: NOT_MINE, manager: 'someone-else', active: true },
  ],
};

const load = (userId) =>
  runManagerServer({ user: MANAGER, seed, input: { action: 'loadDetail', userId, year: 2026, month: 9 } });

describe('SP-179: review deep link is gated by assertReportee', () => {
  test('a direct reportee opens', () => {
    const { data } = load(MINE);
    assert.ok(data.detail, 'detail is returned');
    assert.equal(data.detail.userId, MINE);
    assert.ok(!data.actionError);
  });

  test('someone else\'s reportee is refused and no detail is returned', () => {
    const { data, errors } = load(NOT_MINE);
    assert.equal(data.detail, null);
    assert.match(data.actionError, /own direct reportees/);
    assert.equal(errors.length, 1);
  });

  test('a made-up or empty id is refused the same way, without saying whether it exists', () => {
    for (const bad of ['0'.repeat(32), 'not-an-id', '']) {
      const { data } = load(bad);
      assert.equal(data.detail, null, JSON.stringify(bad));
      assert.match(data.actionError, /own direct reportees/);
    }
  });
});

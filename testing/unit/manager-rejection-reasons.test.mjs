import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runManagerServer, TABLES } from './load-manager-server.mjs';

/**
 * SP-181: quick rejection reasons come from a cleaned option, and a rejection
 * reason must be present and fit the column the server stores it in.
 */

const MANAGER = 'manager-1';
const EMP = 'emp-1';
const seed = () => ({
  sys_user: [{ sys_id: EMP, manager: MANAGER, active: true }],
  lock: [{ sys_id: 'ts-1', u_user: EMP, u_year: 2026, u_month: 10, status: 'submitted' }],
});

const queue = (options) =>
  runManagerServer({ user: MANAGER, seed: seed(), options, input: { action: 'loadQueue', year: 2026, month: 9 } }).data;

const reject = (comment, action = 'reject') =>
  runManagerServer({
    user: MANAGER, seed: seed(),
    input: { action, userId: EMP, userIds: [EMP], comment, year: 2026, month: 9 },
  });

describe('SP-181: quick reasons option', () => {
  test('default offers the four built-in reasons', () => {
    const r = Array.from(queue({}).rejectionReasons);
    assert.equal(r.length, 4);
    assert.ok(r.includes('Missing on-call dates'));
    assert.ok(r.includes('Wrong shift on holiday'));
  });

  test('a custom list is split on |, trimmed, de-duplicated and capped', () => {
    const many = Array.from({ length: 14 }, (_, i) => `Reason ${i}`).join('|');
    assert.deepEqual(Array.from(queue({ rejection_reasons: ' A |b|  |a|B ' }).rejectionReasons), ['A', 'b']);
    assert.equal(queue({ rejection_reasons: many }).rejectionReasons.length, 10);
  });

  test('an over-long reason is cut to 200 characters; an empty option gives none', () => {
    assert.equal(queue({ rejection_reasons: 'x'.repeat(500) }).rejectionReasons[0].length, 200);
    assert.equal(queue({ rejection_reasons: '' }).rejectionReasons.length, 0);
  });

  test('the comment limit is published for the dialogs\' counters', () => {
    assert.equal(queue({}).commentMax, 1000);
  });
});

describe('SP-181: reason validation on the server', () => {
  for (const action of ['reject', 'bulkReject']) {
    test(`${action}: blank and whitespace-only are refused, nothing changes`, () => {
      for (const bad of ['', '   ', '\t\n']) {
        const { data, tables } = reject(bad, action);
        assert.match(data.actionError, /reason is required/i, JSON.stringify(bad));
        assert.equal(tables[TABLES.lock][0].status, 'submitted');
      }
    });

    test(`${action}: a reason over 1000 characters is refused, exactly 1000 is accepted`, () => {
      const long = reject('x'.repeat(1001), action);
      assert.match(long.data.actionError, /too long \(1001 of 1000/);
      assert.equal(long.tables[TABLES.lock][0].status, 'submitted');

      const ok = reject('x'.repeat(1000), action);
      assert.ok(!ok.data.actionError, ok.data.actionError);
      assert.equal(ok.tables[TABLES.lock][0].status, 'rejected');
    });
  }
});

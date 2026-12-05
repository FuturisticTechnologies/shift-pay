import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runManagerServer } from './load-manager-server.mjs';

/**
 * SP-178: the approval queue's page size comes from an option the server
 * validates, and every row carries a sortable submitted timestamp.
 *
 * Sorting and paging themselves run in the browser (c.recalc), so what can be
 * pinned offline is what the server hands them.
 */

const MANAGER = 'manager-1';
const run = (options) =>
  runManagerServer({ user: MANAGER, input: { action: 'loadQueue', year: 2026, month: 9 }, options,
    seed: {
      sys_user: [{ sys_id: 'emp-1', manager: MANAGER, active: true }],
      lock: [{ sys_id: 'ts-1', u_user: 'emp-1', u_year: 2026, u_month: 10, status: 'submitted',
               u_submitted_on: '2026-10-30 09:15:00' }],
    } }).data;

describe('SP-178: default page size', () => {
  test('defaults to 25 and offers 10, 25, 50 and 100', () => {
    const data = run({});
    assert.equal(data.defaultPageSize, 25);
    assert.deepEqual(Array.from(data.pageSizes), [10, 25, 50, 100]);
  });

  test('a listed size is honoured', () => {
    assert.equal(run({ default_page_size: '50' }).defaultPageSize, 50);
  });

  test('an unlisted, zero or junk size falls back to 25', () => {
    for (const bad of ['7', '0', '-10', 'lots', '']) {
      assert.equal(run({ default_page_size: bad }).defaultPageSize, 25, `value ${JSON.stringify(bad)}`);
    }
  });
});

describe('SP-178: sortable submitted timestamp', () => {
  test('a submitted row carries the raw timestamp alongside the display value', () => {
    const row = run({}).rows.find((r) => r.userId === 'emp-1');
    assert.ok(row, 'the reportee is in the queue');
    assert.equal(row.submittedRaw, '2026-10-30 09:15:00');
  });
});

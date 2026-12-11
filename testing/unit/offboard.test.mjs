import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offboardPlan } from '../../tools/offboard/plan.mjs';

const inventory = {
  tables: [{ name: 'submission', archive: true }, { name: 'catalog', archive: false }],
  attachments: ['csv'],
  jobs: ['ShiftPay export'],
  notifications: ['ShiftPay export ready'],
  roles: ['employee'],
};

test('the plan archives the flagged tables first and then uninstalls', () => {
  const steps = offboardPlan(inventory).map(s => s.step);
  assert.deepEqual(steps, ['archive', 'archive_attachments', 'verify_archive', 'uninstall', 'check_leftovers']);
  assert.deepEqual(offboardPlan(inventory)[0].tables, ['submission']);
});

test('an inventory with no roles list is refused before any step is planned', () => {
  const { roles, ...noRoles } = inventory;
  assert.throws(() => offboardPlan(noRoles), /roles/);
});

import { archiveMismatches } from '../../tools/offboard/archive-check.mjs';

test('an archive whose row counts match the live tables has no mismatches', () => {
  assert.deepEqual(archiveMismatches({ submission: 120, csv: 4 }, { submission: 120, csv: 4 }), []);
});

test('a table archived with fewer rows than are live is reported', () => {
  assert.deepEqual(archiveMismatches({ submission: 118, csv: 4 }, { submission: 120, csv: 4 }), ['submission']);
});

import { leftovers, orphanRows } from '../../tools/offboard/orphans.mjs';

test('a clean uninstall leaves no jobs, notifications or roles', () => {
  assert.deepEqual(leftovers({ jobs: [], notifications: [], roles: [] }), []);
});

test('a notification left after uninstall is reported by name', () => {
  assert.deepEqual(leftovers({ jobs: [], notifications: ['ShiftPay export ready'], roles: [] }),
    [{ kind: 'notifications', name: 'ShiftPay export ready' }]);
});

test('a record whose parent was removed is an orphan', () => {
  const rows = [{ id: 'a', parent: 'p1' }, { id: 'b', parent: 'gone' }];
  assert.deepEqual(orphanRows(rows, ['p1']).map(r => r.id), ['b']);
});

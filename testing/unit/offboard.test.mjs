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

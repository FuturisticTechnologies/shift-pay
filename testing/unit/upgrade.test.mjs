import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preCheck } from '../../tools/upgrade/pre-check.mjs';

const touched = [{ table: 'sp_widget', name: 'Employee Calendar' }, { table: 'sys_script_include', name: 'ShiftPayAggregator' }];

test('a customised record the upgrade touches is listed for review', () => {
  const records = [{ table: 'sp_widget', name: 'Employee Calendar', customised: true }];
  assert.deepEqual(preCheck(records, touched).map(r => r.name), ['Employee Calendar']);
});

test('a record the upgrade touches that was never customised is not listed', () => {
  const records = [{ table: 'sp_widget', name: 'Employee Calendar', customised: false }];
  assert.deepEqual(preCheck(records, touched), []);
});

import { skippedUpdates } from '../../tools/upgrade/post-check.mjs';

test('a skipped update is reported with guidance, an applied one is not', () => {
  const out = skippedUpdates([
    { table: 'sp_widget', name: 'Employee Calendar', state: 'skipped' },
    { table: 'sp_widget', name: 'Manager Approval', state: 'applied' },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].name, 'Employee Calendar');
  assert.match(out[0].guidance, /merge/);
});

import { readFileSync } from 'node:fs';

test('the touched-records list names only ShiftPay records', () => {
  const list = JSON.parse(readFileSync(new URL('../../deploy/upgrade/touched.json', import.meta.url), 'utf8'));
  assert.ok(list.touches.length > 0);
  assert.ok(list.touches.every(t => t.name.indexOf('ShiftPay') !== -1 || t.name.indexOf('Employee') !== -1 || t.name.indexOf('Manager') !== -1));
});

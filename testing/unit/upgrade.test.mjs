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

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runChecks } from '../../tools/install/validate.mjs';

const complete = {
  shiftTypes: [{ active: true, rate: 120 }],
  holidayRows: 9,
  exportTarget: 'file_transfer',
  assignmentGroup: 'ShiftPay Operations',
  hrsdPresent: false,
  users: [{ active: true, manager: 'grace.manager' }],
  exportSettings: { file_name_pattern: 'shiftpay-{period}', delimiter: ',' },
};

test('an empty instance fails every check, and each failure carries its hint', () => {
  const r = runChecks({});
  assert.equal(r.passed, false);
  assert.deepEqual(r.failures.map(f => f.id), ['active_shift_types_with_rates', 'holiday_calendar', 'export_target', 'assignment_group', 'export_settings']);
  assert.ok(r.failures.every(f => f.hint.length > 0));
});

test('a complete install passes', () => {
  assert.deepEqual(runChecks(complete), { passed: true, failures: [] });
});

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

test('the example snapshot in the repo passes every post-install check', () => {
  const path = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'deploy', 'install', 'example-snapshot.json');
  const snapshot = JSON.parse(readFileSync(path, 'utf8'));
  assert.deepEqual(runChecks(snapshot), { passed: true, failures: [] });
});

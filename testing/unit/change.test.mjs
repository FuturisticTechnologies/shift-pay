import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestChange, approve } from '../../tools/change/approval.mjs';

const change = requestChange({ requestedBy: 'dev', kind: 'rate', before: 120, after: 130, effectiveDate: '2026-10-01' });

test('the requester cannot approve their own change', () => {
  assert.throws(() => approve(change, 'dev', '2026-09-30T09:00:00Z'), /cannot approve/);
});

test('a different person approves, and the approval is recorded with its time', () => {
  const done = approve(change, 'lead', '2026-09-30T09:00:00Z');
  assert.equal(done.approvedBy, 'lead');
  assert.equal(done.approvedOn, '2026-09-30T09:00:00Z');
});

import { alertNearExport } from '../../tools/change/alert.mjs';

test('a change exactly five days before the export raises the alert', () => {
  assert.equal(alertNearExport('2026-10-01', '2026-10-06', 5), true);
});

test('a change well away from the export does not raise the alert', () => {
  assert.equal(alertNearExport('2026-09-01', '2026-10-06', 5), false);
});

import { diffValues } from '../../tools/change/record.mjs';

test('only the changed field is recorded', () => {
  assert.deepEqual(diffValues({ rate: 120, name: 'Day' }, { rate: 130, name: 'Day' }),
    [{ field: 'rate', before: 120, after: 130 }]);
});

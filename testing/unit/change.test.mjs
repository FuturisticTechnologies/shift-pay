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

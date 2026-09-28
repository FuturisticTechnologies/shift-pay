import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rerunDecision } from '../../tools/export/decision.mjs';
import { previewRerun } from '../../tools/export/preview.mjs';

const admin = { roles: ['admin'] };
const clean = { duplicates: [], newLines: 3 };

test('an admin with a reason and no duplicates may re-run', () => {
  assert.deepEqual(rerunDecision({ user: admin, reason: 'payroll asked', preview: clean }), { allowed: true, reasons: [] });
});

test('a non-admin, a blank reason, or a duplicate each refuse the re-run', () => {
  const r = rerunDecision({ user: { roles: ['manager'] }, reason: '  ', preview: { duplicates: ['e1'], newLines: 0 } });
  assert.equal(r.allowed, false);
  assert.deepEqual(r.reasons, ['not_admin', 'no_reason', 'would_duplicate']);
});

test('a second shift type for the same employee is a new line, not a duplicate', () => {
  const approved = [{ employee: 'e1', shift: 'Day' }, { employee: 'e1', shift: 'Night' }];
  const existing = [{ employee: 'e1', shift: 'Day' }];
  assert.deepEqual(previewRerun(approved, existing), { newLines: 1, duplicates: ['e1|Day'] });
});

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

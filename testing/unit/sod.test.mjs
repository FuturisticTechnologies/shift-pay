import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPromotion } from '../../tools/sod/check.mjs';

test('approving or promoting your own change is flagged, a second person is not', () => {
  assert.deepEqual(checkPromotion({ author: 'dev', approver: 'dev', promoter: 'ops' }), ['self_approval']);
  assert.deepEqual(checkPromotion({ author: 'dev', approver: 'lead', promoter: 'dev' }), ['self_promotion']);
  assert.deepEqual(checkPromotion({ author: 'dev', approver: 'lead', promoter: 'ops' }), []);
});

import { pipelineChangeNeedsTwo } from '../../tools/sod/check.mjs';

test('a pipeline change approved by its author and one other person is still short of two', () => {
  const files = ['.github/workflows/uptime.yml'];
  assert.deepEqual(pipelineChangeNeedsTwo(files, ['dev', 'lead'], 'dev'), ['pipeline_change_needs_second_reviewer']);
  assert.deepEqual(pipelineChangeNeedsTwo(files, ['lead', 'ops'], 'dev'), []);
});

import { exportHistory } from '../../tools/sod/check.mjs';

test('the audit export lists each approval or promotion, in the order given', () => {
  const csv = exportHistory([{ time: '2026-10-01T09:00:00Z', type: 'approval', actor: 'lead', subject: 'PR 12' }]);
  assert.equal(csv, 'time,type,actor,subject\n2026-10-01T09:00:00Z,approval,lead,PR 12\n');
});

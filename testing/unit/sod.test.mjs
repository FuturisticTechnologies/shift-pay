import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPromotion } from '../../tools/sod/check.mjs';

test('approving or promoting your own change is flagged, a second person is not', () => {
  assert.deepEqual(checkPromotion({ author: 'dev', approver: 'dev', promoter: 'ops' }), ['self_approval']);
  assert.deepEqual(checkPromotion({ author: 'dev', approver: 'lead', promoter: 'dev' }), ['self_promotion']);
  assert.deepEqual(checkPromotion({ author: 'dev', approver: 'lead', promoter: 'ops' }), []);
});

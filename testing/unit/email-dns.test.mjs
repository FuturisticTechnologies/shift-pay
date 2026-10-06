import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRecords } from '../../tools/email/evaluate.mjs';

const good = {
  spf: 'v=spf1 include:mail.example.invalid -all',
  dkim: 'v=DKIM1; k=rsa; p=MIIB',
  dmarc: 'v=DMARC1; p=reject; rua=mailto:dmarc@example.invalid',
};

test('complete, enforcing records raise no findings', () => {
  assert.deepEqual(evaluateRecords(good), []);
});

test('missing records are reported by name', () => {
  assert.deepEqual(evaluateRecords({ spf: null, dkim: null, dmarc: null }), ['spf_missing', 'dkim_missing', 'dmarc_not_enforced']);
});

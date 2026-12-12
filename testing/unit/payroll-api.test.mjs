import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canRead } from '../../tools/payroll-api/access.mjs';
import { assertReadOnly } from '../../tools/payroll-api/read-only.mjs';

const role = JSON.parse(readFileSync(new URL('../../deploy/payroll-api/role.json', import.meta.url), 'utf8'));

test('the payroll role can read export runs and CSV attachments', () => {
  assert.equal(canRead(role, 'export_run'), true);
  assert.equal(canRead(role, 'attachment'), true);
});

test('the payroll role cannot read submissions, approvals or rates', () => {
  assert.equal(canRead(role, 'submissions'), false);
  assert.equal(canRead(role, 'approvals'), false);
  assert.equal(canRead(role, 'rates'), false);
});

test('a resource that is neither listed nor denied is refused', () => {
  assert.equal(canRead(role, 'audit_log'), false);
});

test('the shipped role is read-only, and a role with a write grant is refused', () => {
  assert.equal(assertReadOnly(role), true);
  assert.throws(() => assertReadOnly({ ...role, write: ['export_run'] }), /read-only/);
});

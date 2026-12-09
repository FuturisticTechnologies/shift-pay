import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../../tools/access/evaluate.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const policy = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'deploy', 'access', 'policy.json'), 'utf8'));
const ok = { user_name: 'alan.admin', sso: true, mfa: true, local_password_enabled: false };
const snap = (over = {}) => ({ admins: [ok], vault_entries: ['shiftpay_breakglass'], break_glass_logins: [], ...over });

test('a compliant admin raises nothing', () => {
  assert.deepEqual(evaluate(snap(), policy), []);
});

test('an admin without SSO or without MFA is flagged', () => {
  const v = evaluate(snap({ admins: [{ ...ok, sso: false, mfa: false }] }), policy);
  assert.deepEqual(v.map(x => x.kind), ['admin_without_sso', 'admin_without_mfa']);
});

test('a local password on an ordinary admin is flagged', () => {
  const v = evaluate(snap({ admins: [{ ...ok, local_password_enabled: true }] }), policy);
  assert.deepEqual(v.map(x => x.kind), ['local_password_enabled']);
});

test('break-glass must have its password in the vault, and any use is a high-severity alert', () => {
  const bg = { user_name: 'shiftpay_breakglass', sso: false, mfa: false, local_password_enabled: true };
  assert.deepEqual(evaluate(snap({ admins: [bg], vault_entries: [] }), policy).map(x => x.kind), ['break_glass_not_in_vault']);
  const used = evaluate(snap({ break_glass_logins: [{ at: '2026-09-10T08:00:00Z' }] }), policy);
  assert.deepEqual(used, [{ kind: 'break_glass_used', severity: 'high', at: '2026-09-10T08:00:00Z' }]);
});

test('break-glass use is always reported at high severity, even with an otherwise clean snapshot', () => {
  const [finding] = evaluate(snap({ break_glass_logins: [{ at: '2026-10-01T00:00:00Z' }] }), policy);
  assert.equal(finding.severity, 'high');
  assert.equal(finding.kind, 'break_glass_used');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planRollback, buildInstallArgv } from '../../tools/rollback/rollback.mjs';
import { smokeCheck } from '../../tools/rollback/post-deploy-checks.mjs';

test('planRollback refuses when no known-good version is recorded', () => {
  assert.throws(() => planRollback({ version: null }), /No known-good version/);
  assert.throws(() => planRollback({ version: '   ' }), /No known-good version/);
  assert.throws(() => planRollback(null), /No known-good version/);
});

test('planRollback returns the recorded version, trimmed', () => {
  assert.equal(planRollback({ version: ' 2026.12.04 ', commit: 'c151dfb' }).version, '2026.12.04');
});

test('buildInstallArgv passes the version as a single argument', () => {
  assert.deepEqual(buildInstallArgv('install-app --version {version}', '1.4.2'), ['install-app', '--version', '1.4.2']);
  assert.throws(() => buildInstallArgv('install-app --latest', '1.4.2'), /must contain \{version\}/);
});

test('smokeCheck passes redirects and flags 5xx and network errors', async () => {
  const fake = async url => {
    if (url.endsWith('/broken')) return { status: 503 };
    if (url.endsWith('/down')) throw new Error('ECONNREFUSED');
    return { status: 302 };
  };
  const failures = await smokeCheck('https://inst.example', ['/shiftpay', '/broken', '/down'], fake);
  assert.equal(failures.length, 2);
});

test('smokeCheck also fails on 4xx, so a missing page is caught', async () => {
  const fake = async () => ({ status: 404 });
  assert.equal((await smokeCheck('https://inst.example', ['/shiftpay'], fake)).length, 1);
});

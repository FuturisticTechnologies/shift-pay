import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drift } from '../../tools/hardening/drift.mjs';

const baseline = JSON.parse(readFileSync(new URL('../../deploy/hardening/baseline.json', import.meta.url), 'utf8'));

test('an instance that matches the baseline has no drift', () => {
  assert.deepEqual(drift(baseline, JSON.parse(JSON.stringify(baseline))), []);
});

test('a session timeout changed on the instance is reported as drift', () => {
  assert.deepEqual(drift(baseline, { ...baseline, sessionTimeoutMinutes: 240 }), ['sessionTimeoutMinutes']);
});

import { unapprovedDrift, recordException } from '../../tools/hardening/exceptions.mjs';

test('drift with an approved exception is not reported, other drift still is', () => {
  const exceptions = [{ setting: 'sessionTimeoutMinutes', reason: 'long clinic shifts', approvedBy: 'ops-lead' }];
  assert.deepEqual(unapprovedDrift(['sessionTimeoutMinutes', 'scriptSandbox'], exceptions), ['scriptSandbox']);
});

test('an exception with no approver is refused', () => {
  assert.throws(() => recordException({ setting: 'scriptSandbox', reason: 'legacy widget' }), /approver/);
});

import { renderDrift } from '../../tools/hardening/report.mjs';

test('the report names the drifted setting with both values', () => {
  const md = renderDrift({ sessionTimeoutMinutes: 30 }, { sessionTimeoutMinutes: 240 }, ['sessionTimeoutMinutes']);
  assert.match(md, /sessionTimeoutMinutes: baseline 30, instance 240/);
});

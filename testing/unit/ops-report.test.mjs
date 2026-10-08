import { test } from 'node:test';
import assert from 'node:assert/strict';
import { uptimePercent } from '../../tools/ops-report/build.mjs';

test('uptime is the share of ok runs, rounded to two decimals', () => {
  assert.equal(uptimePercent([{ status: 'ok' }, { status: 'ok' }, { status: 'failed' }]), 66.67);
});

test('a month with no runs has no uptime figure, not a made-up one', () => {
  assert.equal(uptimePercent([]), null);
});

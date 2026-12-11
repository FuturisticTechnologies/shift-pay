import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canGoLive } from '../../tools/rehearsal/gate.mjs';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse('2026-09-20T12:00:00Z');
const rec = (version, daysAgo, status = 'passed') => ({ version, status, startedAt: new Date(now - daysAgo * DAY).toISOString() });

test('no passed rehearsal of the version blocks go-live', () => {
  assert.equal(canGoLive([rec('1.4.0', 1, 'failed')], '1.4.0', now).ok, false);
  assert.equal(canGoLive([rec('1.3.0', 1)], '1.4.0', now).ok, false);
});

test('a rehearsal from 14 days ago still allows go-live, 15 days does not', () => {
  assert.equal(canGoLive([rec('1.4.0', 14)], '1.4.0', now).ok, true);
  assert.equal(canGoLive([rec('1.4.0', 15)], '1.4.0', now).ok, false);
});

test('the most recent passed rehearsal decides, not the oldest', () => {
  assert.equal(canGoLive([rec('1.4.0', 30), rec('1.4.0', 2)], '1.4.0', now).ok, true);
});

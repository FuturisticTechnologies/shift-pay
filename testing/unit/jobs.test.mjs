import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../../tools/jobs/status.mjs';

const MIN = 60 * 1000;
const now = Date.parse('2026-09-10T12:00:00Z');
const job = { name: 'x', enabled: true, interval_minutes: 60, grace_minutes: 10, max_minutes: 5 };
const run = (startedMinAgo, durationMin = 1, status = 'ok') => ({
  startedAt: new Date(now - startedMinAgo * MIN).toISOString(),
  finishedAt: new Date(now - startedMinAgo * MIN + durationMin * MIN).toISOString(),
  status,
});

test('a disabled job is flagged whatever its last run', () => {
  assert.equal(classify({ ...job, enabled: false }, run(5), now).status, 'disabled');
});

test('a job that has never run, or is past its grace period, is overdue', () => {
  assert.equal(classify(job, null, now).status, 'overdue');
  assert.equal(classify(job, run(90), now).status, 'overdue');
});

test('a run within its schedule and duration is ok, and a failed run says so', () => {
  assert.equal(classify(job, run(30), now).status, 'ok');
  assert.equal(classify(job, run(30, 1, 'failed'), now).status, 'failed');
});

test('a run longer than its max duration is flagged as long running', () => {
  assert.equal(classify(job, run(30, 9), now).status, 'long_running');
});

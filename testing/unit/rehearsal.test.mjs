import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSteps } from '../../tools/rehearsal/rehearse.mjs';

const steps = [{ name: 'install' }, { name: 'smoke' }];
const ticker = () => { let t = 0; return () => (t += 100); };

test('every step runs in order and each one is timed', async () => {
  const seen = [];
  const record = await runSteps(steps, async s => { seen.push(s.name); }, ticker());
  assert.deepEqual(seen, ['install', 'smoke']);
  assert.deepEqual(record.steps.map(s => s.status), ['passed', 'passed']);
  assert.ok(record.steps.every(s => s.ms > 0));
});

test('a failed step stops the rehearsal and the remaining steps are marked not run', async () => {
  const seen = [];
  const run = async s => { seen.push(s.name); if (s.name === 'install') throw new Error('disk full'); };
  const record = await runSteps([{ name: 'install' }, { name: 'smoke' }, { name: 'atf' }], run, ticker());
  assert.deepEqual(seen, ['install']);
  assert.equal(record.status, 'failed');
  assert.deepEqual(record.steps.map(s => s.status), ['failed', 'not_run', 'not_run']);
  assert.equal(record.steps[0].error, 'disk full');
});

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

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FAULTS } from '../../tools/export-faults/faults.mjs';
import { makeDeps } from '../../tools/export-faults/harness.mjs';
import { exportRun } from '../../tools/export-faults/reference-export.mjs';

test('every injected fault fails the run, raises one admin alert and writes a failed log entry', async () => {
  for (const fault of FAULTS) {
    const deps = makeDeps(fault);
    const result = await exportRun(deps, 'run-1');
    assert.equal(result.status, 'failed', fault);
    assert.equal(deps.alerts.length, 1, fault);
    assert.equal(deps.runLog.at(-1).status, 'failed', fault);
  }
});

test('a rerun after a failed attachment write gives one target line, not a duplicate', async () => {
  const deps = makeDeps('attachment_write_fails');
  await exportRun(deps, 'run-2');
  const retry = makeDeps('none');
  retry.targets = deps.targets;
  const result = await exportRun(retry, 'run-2');
  assert.equal(result.status, 'success');
  assert.deepEqual(retry.targets, ['run-2']);
});

import { runAll } from '../../tools/export-faults/run.mjs';

test('the nightly runner catches every fault', async () => {
  const results = await runAll();
  assert.equal(results.length, FAULTS.length);
  assert.ok(results.every(r => r.caught), JSON.stringify(results));
});

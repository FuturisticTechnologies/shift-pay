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

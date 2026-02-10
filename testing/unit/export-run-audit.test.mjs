import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildAuditLog } from '../../tools/analyst/export-run-audit.mjs';

const run = (id, at, extra = {}) => ({
  run_id: id, run_at: at, run_by: 'payroll-admin', pay_period: '2026-10',
  file_name: `payroll_2026-10_${id}.csv`, row_count: '42', status: 'success', ...extra,
});

describe('buildAuditLog', () => {
  test('lists runs oldest first, whatever order they arrive in', () => {
    const log = buildAuditLog([run('r2', '2026-11-05T10:00:00Z'), run('r1', '2026-11-03T09:15:00Z')]);
    assert.deepEqual(log.map((r) => r.run_id), ['r1', 'r2']);
  });

  test('a failed run is flagged and keeps its error text', () => {
    const [r] = buildAuditLog([run('r1', '2026-11-03T09:15:00Z', { status: 'failed', error: 'attachment rejected' })]);
    assert.equal(r.flags, 'FAILED');
    assert.equal(r.error, 'attachment rejected');
  });

  test('a second successful run for the same period is RUN_TWICE; the first is not flagged', () => {
    const log = buildAuditLog([
      run('r1', '2026-11-03T09:15:00Z'),
      run('r2', '2026-11-04T09:15:00Z'),
    ]);
    assert.equal(log[0].flags, '');
    assert.equal(log[1].flags, 'RUN_TWICE');
  });

  test('a failed run followed by a success is not a double run', () => {
    const log = buildAuditLog([
      run('r1', '2026-11-03T09:15:00Z', { status: 'failed', error: 'timeout' }),
      run('r2', '2026-11-03T10:00:00Z'),
    ]);
    assert.equal(log[1].flags, '');
  });

  test('runs for different periods are not compared with each other', () => {
    const log = buildAuditLog([
      run('r1', '2026-11-03T09:15:00Z', { pay_period: '2026-10' }),
      run('r2', '2026-11-04T09:15:00Z', { pay_period: '2026-09' }),
    ]);
    assert.deepEqual(log.map((r) => r.flags), ['', '']);
  });

  test('missing file name and zero rows are flagged on successful runs', () => {
    const [r] = buildAuditLog([run('r1', '2026-11-03T09:15:00Z', { file_name: '', row_count: '0' })]);
    assert.equal(r.flags, 'NO_FILE; ZERO_ROWS');
  });

  test('bad input is refused rather than logged', () => {
    assert.throws(() => buildAuditLog([run('r1', 'yesterday')]), /not a date-time/);
    assert.throws(() => buildAuditLog([run('r1', '2026-11-03T09:15:00Z', { pay_period: '2026/10' })]), /not YYYY-MM/);
    assert.throws(() => buildAuditLog([run('r1', '2026-11-03T09:15:00Z', { status: 'ok' })]), /not success or failed/);
  });
});

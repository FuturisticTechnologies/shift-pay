import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runScorecard } from '../../tools/analyst/data-quality-scorecard.mjs';

const shift = (id, over = {}) => ({ shift_id: id, worker_id: 'W1', site: 'LDN', start_date: '2026-09-07', hours: '8.00', ...over });
const sheet = (id, shiftId, over = {}) => ({ timesheet_id: id, shift_id: shiftId, worker_id: 'W1', hours_worked: '8.00', status: 'approved', ...over });
const line = (id, sheetId, over = {}) => ({ pay_line_id: id, timesheet_id: sheetId, worker_id: 'W1', paid_hours: '8.00', amount: '96.00', ...over });

const score = (o = {}) => runScorecard({ shifts: [], timesheets: [], payRuns: [], targetPassPct: '99', ...o });
const row = (r, id) => r.scorecard.find((s) => s.check_id === id);

describe('a clean set of tables', () => {
  test('passes every check with a pass rate of 100', () => {
    const r = score({ shifts: [shift('S1')], timesheets: [sheet('T1', 'S1')], payRuns: [line('L1', 'T1')] });
    assert.ok(r.scorecard.every((s) => s.status === 'PASS' && s.pass_rate_pct === '100.00'));
    assert.deepEqual(r.failures, []);
  });
});

describe('nulls', () => {
  test('a blank required field fails the required-fields check and names the field', () => {
    const r = score({ shifts: [shift('S1'), shift('S2', { site: '' })] });
    assert.deepEqual([row(r, 'S1').rows_checked, row(r, 'S1').failed, row(r, 'S1').pass_rate_pct], [2, 1, '50.00']);
    assert.equal(r.failures[0].detail, 'blank: site');
  });

  test('a blank value is not charged again to the checks that read it', () => {
    const r = score({ shifts: [shift('S1', { hours: '' })] });
    assert.deepEqual([row(r, 'S4').rows_checked, row(r, 'S4').status], [0, 'NOT_RUN']);
  });
});

describe('duplicates', () => {
  test('every row that shares an id fails, including the first', () => {
    const r = score({ shifts: [shift('S1'), shift('S1', { start_date: '2026-09-08' }), shift('S2')] });
    assert.deepEqual([row(r, 'S2').rows_checked, row(r, 'S2').failed], [3, 2]);
  });
});

describe('ranges and dates', () => {
  test('shift hours must be above zero and no more than 24', () => {
    const r = score({ shifts: [shift('S1', { hours: '24.00' }), shift('S2', { hours: '24.01' }), shift('S3', { hours: '0.01' }), shift('S4', { hours: 'eight' })] });
    assert.deepEqual(r.failures.filter((f) => f.check_id === 'S4').map((f) => f.row_key), ['S2', 'S4']);
  });

  test('timesheet hours of zero are allowed', () => {
    const r = score({ timesheets: [sheet('T1', 'S1', { hours_worked: '0.00' })] });
    assert.equal(row(r, 'T3').failed, 0);
  });

  test('an impossible date fails the date check', () => {
    const r = score({ shifts: [shift('S1', { start_date: '2026-31-09' }), shift('S2', { start_date: '2026-09-31' })] });
    assert.equal(row(r, 'S3').failed, 2);
  });

  test('a negative pay amount fails', () => {
    const r = score({ payRuns: [line('L1', 'T1', { amount: '-96.00' }), line('L2', 'T1')] });
    assert.deepEqual([row(r, 'P5').failed, r.failures.find((f) => f.check_id === 'P5').detail], [1, 'amount -96.00 is negative']);
  });
});

describe('broken links', () => {
  test('a timesheet pointing at a shift that does not exist fails', () => {
    const r = score({ shifts: [shift('S1')], timesheets: [sheet('T1', 'S1'), sheet('T2', 'S9')] });
    assert.deepEqual([row(r, 'T4').failed, r.failures.find((f) => f.check_id === 'T4').detail], [1, 'shift_id S9 is not in shifts']);
  });

  test('a pay line pointing at a missing timesheet fails', () => {
    const r = score({ timesheets: [sheet('T1', 'S1')], payRuns: [line('L1', 'T1'), line('L2', 'T9')] });
    assert.equal(row(r, 'P4').failed, 1);
  });

  test('a timesheet for a different worker than its shift fails the worker check', () => {
    const r = score({ shifts: [shift('S1')], timesheets: [sheet('T1', 'S1', { worker_id: 'W2' })] });
    assert.deepEqual([row(r, 'T5').failed, r.failures[0].detail], [1, 'worker W2 differs from W1 on shifts']);
  });

  test('a broken link is not also charged to the worker check', () => {
    const r = score({ timesheets: [sheet('T1', 'S9')] });
    assert.deepEqual([row(r, 'T4').failed, row(r, 'T5').rows_checked], [1, 0]);
  });
});

describe('status against the target', () => {
  const twoOfThree = { shifts: [shift('S1'), shift('S2'), shift('S3', { site: '' })] };

  test('is PASS at or above the target and FAIL below it', () => {
    assert.equal(row(score({ ...twoOfThree, targetPassPct: '66.66' }), 'S1').status, 'PASS');
    assert.equal(row(score({ ...twoOfThree, targetPassPct: '66.67' }), 'S1').status, 'FAIL');
  });

  test('a target of 100 needs every row to pass', () => {
    assert.equal(row(score({ ...twoOfThree, targetPassPct: '100' }), 'S1').status, 'FAIL');
  });
});

describe('worst offenders', () => {
  test('lists the workers with the most failures for a check, largest first, up to the limit', () => {
    const shifts = [
      shift('S1', { worker_id: 'W1', site: '' }), shift('S2', { worker_id: 'W2', site: '' }), shift('S3', { worker_id: 'W2', site: '' }),
      shift('S4', { worker_id: 'W3', site: '' }), shift('S5', { worker_id: '', site: '' }),
    ];
    const r = score({ shifts, offenders: 2 });
    assert.deepEqual(r.worst.filter((w) => w.check_id === 'S1').map((w) => [w.worker_id, w.failed_rows]), [['W2', 2], ['(blank)', 1]]);
  });
});

describe('inputs that stop the run', () => {
  test('the target has no default', () => {
    assert.throws(() => runScorecard({ shifts: [], timesheets: [], payRuns: [] }), /targetPassPct is required/);
  });

  test('a target outside 0 to 100', () => {
    assert.throws(() => score({ targetPassPct: '101' }), /from 0 to 100/);
    assert.throws(() => score({ targetPassPct: 'high' }), /from 0 to 100/);
  });

  test('a limit that is not a whole number of at least 1', () => {
    assert.throws(() => score({ offenders: 0 }), /offenders must be/);
  });
});

describe('zero hours', () => {
  test('a zero-hour shift fails the shift hours check', () => {
    const r = score({ shifts: [shift('S1', { hours: '0.00' }), shift('S2', { hours: '0.01' })] });
    assert.deepEqual(r.failures.filter((f) => f.check_id === 'S4').map((f) => f.row_key), ['S1']);
  });

  test('a zero-hour timesheet and a zero-hour pay line pass', () => {
    const r = score({ timesheets: [sheet('T1', 'S1', { hours_worked: '0' })], payRuns: [line('L1', 'T1', { paid_hours: '0' })] });
    assert.deepEqual([row(r, 'T3').failed, row(r, 'P3').failed], [0, 0]);
  });
});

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

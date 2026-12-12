import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { findExceptions, judge } from '../../tools/analyst/payrun-exceptions.mjs';

const paid = (worker, hours, run = 'R1') => ({ run_id: run, worker_id: worker, paid_hours: hours });
const sched = (worker, hours, run = 'R1') => ({ run_id: run, worker_id: worker, scheduled_hours: hours });
const sheet = (worker, hours, status = 'approved', run = 'R1') => ({ run_id: run, worker_id: worker, timesheet_hours: hours, status });
const leaveOf = (worker, status = 'approved', run = 'R1') => ({ run_id: run, worker_id: worker, status });

const find = (o) => findExceptions({ payRuns: [], schedule: [], timesheets: [], leave: [], aboveHours: '4', ...o });

describe('zero paid', () => {
  test('a scheduled worker paid nothing on approved leave is genuine', () => {
    const { rows } = find({ payRuns: [paid('W1', '0')], schedule: [sched('W1', '40')], leave: [leaveOf('W1')] });
    assert.deepEqual([rows[0].exception, rows[0].verdict, rows[0].on_leave], ['ZERO_PAID', 'GENUINE', 'Y']);
  });

  test('leave that is not approved does not count', () => {
    const { rows } = find({ payRuns: [paid('W1', '0')], schedule: [sched('W1', '40')], leave: [leaveOf('W1', 'requested')] });
    assert.equal(rows[0].verdict, 'DATA_ERROR');
    assert.equal(rows[0].reason, 'no approved timesheet for the run');
  });

  test('an approved timesheet with hours that were not paid is a data error', () => {
    const { rows } = find({ payRuns: [paid('W1', '0')], schedule: [sched('W1', '40')], timesheets: [sheet('W1', '38')] });
    assert.equal(rows[0].verdict, 'DATA_ERROR');
    assert.match(rows[0].reason, /38\.00 hours but none were paid/);
  });

  test('an approved timesheet of zero hours is genuine', () => {
    const { rows } = find({ payRuns: [paid('W1', '0')], schedule: [sched('W1', '40')], timesheets: [sheet('W1', '0')] });
    assert.equal(rows[0].verdict, 'GENUINE');
  });

  test('a scheduled worker with no pay run row is paid zero', () => {
    const { rows } = find({ schedule: [sched('W1', '40')] });
    assert.deepEqual([rows[0].exception, rows[0].paid_hours], ['ZERO_PAID', '0.00']);
  });

  test('a worker who is not scheduled and paid nothing is not an exception', () => {
    assert.deepEqual(find({ payRuns: [paid('W1', '0')], schedule: [sched('W1', '0')] }).rows, []);
  });
});

describe('above expected', () => {
  test('is genuine when the approved timesheet covers the hours paid', () => {
    const { rows } = find({ payRuns: [paid('W1', '52')], schedule: [sched('W1', '40')], timesheets: [sheet('W1', '52')] });
    assert.deepEqual([rows[0].exception, rows[0].verdict], ['ABOVE_EXPECTED', 'GENUINE']);
  });

  test('is a data error when the timesheet has fewer hours than were paid', () => {
    const { rows } = find({ payRuns: [paid('W1', '32')], schedule: [sched('W1', '20')], timesheets: [sheet('W1', '20')] });
    assert.equal(rows[0].verdict, 'DATA_ERROR');
    assert.equal(rows[0].reason, 'paid 32.00 but the approved timesheet has 20.00');
  });

  test('a timesheet that is only submitted is not approved', () => {
    const { rows } = find({ payRuns: [paid('W1', '52')], schedule: [sched('W1', '40')], timesheets: [sheet('W1', '52', 'submitted')] });
    assert.equal(rows[0].reason, 'paid above schedule with no approved timesheet');
  });

  test('a worker paid but not scheduled counts against a schedule of zero', () => {
    const { rows } = find({ payRuns: [paid('W9', '8')] });
    assert.deepEqual([rows[0].scheduled_hours, rows[0].exception], ['0.00', 'ABOVE_EXPECTED']);
  });
});

describe('judge', () => {
  test('is a plain function of the approved records', () => {
    assert.deepEqual(judge('ZERO_PAID', { paid: 0n, timesheet: null, onLeave: true }), ['GENUINE', 'approved leave for the run']);
  });
});

describe('summary by run', () => {
  test('counts each kind and each verdict per run', () => {
    const { summary } = find({
      payRuns: [paid('W1', '0'), paid('W2', '52'), paid('W3', '0', 'R2')],
      schedule: [sched('W1', '40'), sched('W2', '40'), sched('W3', '40', 'R2')],
      timesheets: [sheet('W2', '52')],
      leave: [leaveOf('W1')],
    });
    assert.deepEqual(summary, [
      { run_id: 'R1', zero_paid: 1, above_expected: 1, genuine: 2, data_errors: 0 },
      { run_id: 'R2', zero_paid: 1, above_expected: 0, genuine: 0, data_errors: 1 },
    ]);
  });

  test('a run with no exceptions has no row', () => {
    assert.deepEqual(find({ payRuns: [paid('W1', '40')], schedule: [sched('W1', '40')] }).summary, []);
  });
});

describe('inputs that stop the run', () => {
  test('the threshold has no default', () => {
    assert.throws(() => findExceptions({ payRuns: [], schedule: [], timesheets: [] }), /aboveHours is required/);
  });

  test('a negative threshold', () => {
    assert.throws(() => find({ aboveHours: '-1' }), /must not be negative/);
  });

  test('hours with more than two places', () => {
    assert.throws(() => find({ payRuns: [paid('W1', '1.234')] }), /paid_hours "1\.234"/);
  });
});

describe('the threshold boundary', () => {
  test('hours exactly at the threshold above the schedule are not well above it', () => {
    assert.deepEqual(find({ payRuns: [paid('W1', '44')], schedule: [sched('W1', '40')] }).rows, []);
  });

  test('one hundredth beyond the threshold is', () => {
    assert.equal(find({ payRuns: [paid('W1', '44.01')], schedule: [sched('W1', '40')] }).rows.length, 1);
  });

  test('a threshold of zero flags any hour above the schedule but not equal hours', () => {
    assert.equal(find({ aboveHours: '0', payRuns: [paid('W1', '40.01'), paid('W2', '40')], schedule: [sched('W1', '40'), sched('W2', '40')] }).rows.length, 1);
  });
});

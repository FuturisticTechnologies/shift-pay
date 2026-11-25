import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildHoursGap, averageOf } from '../../tools/analyst/scheduled-vs-worked.mjs';

const week = (worker, weekStart, scheduled, worked, paid, site = 'LDN') =>
  ({ worker_id: worker, site, week_start: weekStart, scheduled_hours: scheduled, worked_hours: worked, paid_hours: paid });
const gap = (weekly) => buildHoursGap({ weekly });

describe('by worker', () => {
  test('sums the hours and gives the average weekly variance', () => {
    const { workers } = gap([week('W1', '2026-09-07', '40', '44', '44'), week('W1', '2026-09-14', '40', '38', '40')]);
    assert.deepEqual(workers[0], {
      worker_id: 'W1', site: 'LDN', weeks: 2, scheduled_hours: '80.00', worked_hours: '82.00', paid_hours: '84.00',
      average_variance: '1.00', largest_variance: '4.00', largest_week: '2026-09-07', paid_minus_worked: '2.00',
    });
  });

  test('a worker at two sites has a row for each', () => {
    const { workers } = gap([week('W1', '2026-09-07', '20', '20', '20', 'LDN'), week('W1', '2026-09-07', '20', '22', '22', 'MAN')]);
    assert.deepEqual(workers.map((w) => [w.worker_id, w.site, w.weeks]), [['W1', 'LDN', 1], ['W1', 'MAN', 1]]);
  });

  test('the average rounds half away from zero', () => {
    assert.equal(averageOf(100n, 3), '0.33');
    assert.equal(averageOf(-100n, 3), '-0.33');
    assert.equal(averageOf(50n, 4), '0.13');
    assert.equal(averageOf(-50n, 4), '-0.13');
  });
});

describe('by site', () => {
  test('combines the workers of a site', () => {
    const { sites } = gap([week('W1', '2026-09-07', '40', '44', '44'), week('W2', '2026-09-07', '40', '36', '36'), week('W3', '2026-09-07', '10', '10', '10', 'MAN')]);
    assert.deepEqual(sites.map((s) => [s.site, s.weeks, s.scheduled_hours, s.average_variance]), [['LDN', 2, '80.00', '0.00'], ['MAN', 1, '10.00', '0.00']]);
  });
});

describe('main source of the gap', () => {
  test('hours worked beyond schedule are under-scheduling', () => {
    const { sources } = gap([week('W1', '2026-09-07', '40', '48', '48'), week('W2', '2026-09-07', '40', '38', '38')]);
    assert.deepEqual(sources.find((s) => s.scope === 'ALL'), {
      scope: 'ALL', under_scheduled_hours: '8.00', over_scheduled_hours: '2.00', main_source: 'UNDER_SCHEDULING',
    });
  });

  test('hours scheduled beyond what was worked are over-scheduling', () => {
    const { sources } = gap([week('W1', '2026-09-07', '40', '30', '30'), week('W2', '2026-09-07', '40', '42', '42')]);
    assert.equal(sources[0].main_source, 'OVER_SCHEDULING');
  });

  test('equal amounts either way are BALANCED, and a site with no gap is too', () => {
    assert.equal(gap([week('W1', '2026-09-07', '40', '40', '40')]).sources[0].main_source, 'BALANCED');
    assert.equal(gap([week('W1', '2026-09-07', '40', '44', '44'), week('W2', '2026-09-07', '40', '36', '36')]).sources[0].main_source, 'BALANCED');
  });

  test('each site is judged on its own, then ALL', () => {
    const { sources } = gap([week('W1', '2026-09-07', '40', '48', '48'), week('W2', '2026-09-07', '40', '32', '32', 'MAN')]);
    assert.deepEqual(sources.map((s) => [s.scope, s.main_source]), [['LDN', 'UNDER_SCHEDULING'], ['MAN', 'OVER_SCHEDULING'], ['ALL', 'BALANCED']]);
  });
});

describe('inputs that stop the run', () => {
  test('a worker, site and week given twice', () => {
    assert.throws(() => gap([week('W1', '2026-09-07', '40', '40', '40'), week('W1', '2026-09-07', '40', '41', '41')]), /W1 LDN 2026-09-07 appears more than once/);
  });

  test('a week that is not a date', () => {
    assert.throws(() => gap([week('W1', 'week 36', '40', '40', '40')]), /week_start "week 36"/);
  });

  test('hours with more than two places', () => {
    assert.throws(() => gap([week('W1', '2026-09-07', '40', '40.005', '40')]), /at most 2 places/);
  });

  test('blank hours are an error, not zero', () => {
    assert.throws(() => gap([week('W1', '2026-09-07', '40', '', '40')]), /not a decimal/);
  });
});

describe('an empty extract', () => {
  test('has no rows and a BALANCED overall source', () => {
    const r = gap([]);
    assert.deepEqual([r.workers, r.sites], [[], []]);
    assert.equal(r.sources[0].main_source, 'BALANCED');
  });
});

describe('the largest variance', () => {
  test('is the biggest in size, so a large under-run is not hidden by a small overrun', () => {
    const { workers } = gap([week('W1', '2026-09-07', '40', '41', '41'), week('W1', '2026-09-14', '40', '30', '30')]);
    assert.deepEqual([workers[0].largest_variance, workers[0].largest_week], ['-10.00', '2026-09-14']);
  });

  test('an equal size goes to the earlier week and keeps its sign', () => {
    const { workers } = gap([week('W1', '2026-09-14', '40', '45', '45'), week('W1', '2026-09-07', '40', '35', '35')]);
    assert.deepEqual([workers[0].largest_variance, workers[0].largest_week], ['-5.00', '2026-09-07']);
  });

  test('a worker whose every week matches the schedule has a largest variance of zero', () => {
    const { workers } = gap([week('W1', '2026-09-07', '40', '40', '40'), week('W1', '2026-09-14', '40', '40', '40')]);
    assert.deepEqual([workers[0].largest_variance, workers[0].largest_week], ['0.00', '2026-09-07']);
  });
});

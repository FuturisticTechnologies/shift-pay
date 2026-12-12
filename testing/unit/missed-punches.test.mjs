import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildPunchReport, direction } from '../../tools/analyst/missed-punches.mjs';

let n = 0;
// Week of Mon 2026-09-07 unless a date is given.
const punch = (site, shift, dir, outcome, cause = '', date = '2026-09-08') =>
  ({ punch_id: `P${++n}`, site, shift, date, direction: dir, outcome, cause });

const run = (punches, minPunches = 1) => buildPunchReport({ punches, minPunches });

describe('weekly tally', () => {
  test('counts missed and corrected by direction and gives the rate', () => {
    const r = run([
      punch('LDN', 'early', 'in', 'ok'), punch('LDN', 'early', 'out', 'missed'),
      punch('LDN', 'early', 'in', 'corrected'), punch('LDN', 'early', 'out', 'ok'),
    ]);
    assert.deepEqual(r.weekly, [{
      site: 'LDN', shift: 'early', week_start: '2026-09-07', punches: 4, missed_in: 0, missed_out: 1,
      corrected_in: 1, corrected_out: 0, exceptions: 2, rate_pct: '50.00',
    }]);
  });

  test('events in different weeks are separate rows', () => {
    const r = run([punch('LDN', 'early', 'in', 'ok'), punch('LDN', 'early', 'in', 'ok', '', '2026-09-15')]);
    assert.deepEqual(r.weekly.map((w) => w.week_start), ['2026-09-07', '2026-09-14']);
  });

  test('the rate is rounded half up to two places', () => {
    const r = run([punch('A', 's', 'in', 'missed'), punch('A', 's', 'in', 'ok'), punch('A', 's', 'in', 'ok')]);
    assert.equal(r.weekly[0].rate_pct, '33.33');
  });
});

describe('site ranking', () => {
  const punches = [
    ...[['A', 'ok'], ['A', 'ok'], ['A', 'ok'], ['A', 'missed']].map(([s, o]) => punch(s, 'x', 'in', o)),
    ...[['B', 'missed'], ['B', 'missed'], ['B', 'corrected'], ['B', 'ok']].map(([s, o]) => punch(s, 'x', 'in', o)),
    punch('C', 'x', 'in', 'missed'),
  ];

  test('the highest rate is ranked first', () => {
    const r = run(punches, 4);
    assert.deepEqual(r.sites.filter((s) => s.rank).map((s) => [s.site, s.rank, s.rate_pct]), [['B', 1, '75.00'], ['A', 2, '25.00']]);
  });

  test('a site below the minimum volume is listed last and not ranked', () => {
    const r = run(punches, 4);
    const c = r.sites[r.sites.length - 1];
    assert.equal(c.site, 'C');
    assert.equal(c.rank, '');
    assert.equal(c.note, 'LOW_VOLUME');
  });

  test('minPunches has no default', () => {
    assert.throws(() => buildPunchReport({ punches }), /minPunches is required/);
  });
});

describe('causes', () => {
  test('an exception with no cause is counted as not recorded', () => {
    const r = run([
      punch('A', 's', 'in', 'missed', 'badge fault'), punch('A', 's', 'in', 'missed', 'badge fault'),
      punch('A', 's', 'out', 'corrected'), punch('A', 's', 'out', 'ok'),
    ]);
    assert.deepEqual(r.causes, [
      { site: 'A', cause: 'badge fault', events: 2, share_pct: '66.67' },
      { site: 'A', cause: 'not recorded', events: 1, share_pct: '33.33' },
    ]);
  });
});

describe('trend', () => {
  const week = (date, ok, bad) => [
    ...Array.from({ length: ok }, () => punch('A', 's', 'in', 'ok', '', date)),
    ...Array.from({ length: bad }, () => punch('A', 's', 'in', 'missed', '', date)),
  ];

  test('week on week change is in percentage points', () => {
    const r = run([...week('2026-09-07', 2, 2), ...week('2026-09-14', 3, 1)]);
    assert.deepEqual(r.trend.map((t) => [t.rate_pct, t.change_pp]), [['50.00', ''], ['25.00', '-25.00']]);
  });

  test('a falling rate over the weeks is FALLING', () => {
    const r = run([...week('2026-09-07', 2, 2), ...week('2026-09-14', 3, 1), ...week('2026-09-21', 4, 0)]);
    assert.equal(r.direction, 'FALLING');
  });

  test('a rising rate is RISING and an unchanged one is FLAT', () => {
    assert.equal(run([...week('2026-09-07', 4, 0), ...week('2026-09-14', 2, 2)]).direction, 'RISING');
    assert.equal(run([...week('2026-09-07', 3, 1), ...week('2026-09-14', 3, 1)]).direction, 'FLAT');
  });

  test('one week is not enough to call a trend', () => {
    assert.equal(direction([{ punches: 4, exceptions: 1 }]), 'NOT_ENOUGH_WEEKS');
  });
});

describe('bad input', () => {
  test('a direction that is not in or out stops the run', () => {
    assert.throws(() => run([punch('A', 's', 'sideways', 'ok')]), /direction "sideways"/);
  });

  test('a date that is not YYYY-MM-DD stops the run', () => {
    assert.throws(() => run([punch('A', 's', 'in', 'ok', '', '08/09/2026')]), /not YYYY-MM-DD/);
  });
});

describe('outcomes', () => {
  test('an outcome the tool does not know is not counted as OK', () => {
    assert.throws(() => run([punch('A', 's', 'in', 'late')]), /outcome "late"/);
  });

  test('ok is never an exception', () => {
    assert.equal(run([punch('A', 's', 'in', 'ok')]).weekly[0].exceptions, 0);
  });
});

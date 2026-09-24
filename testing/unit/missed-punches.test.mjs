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

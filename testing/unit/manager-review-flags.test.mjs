import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runManagerServer, TABLES } from './load-manager-server.mjs';

/**
 * SP-182: advisory review flags in the manager's drill-in.
 *
 *   on-call days      a month with unusually many on-call days
 *   long run          a long unbroken run of worked days
 *   cost              cost well above the trailing average (only when pay is shown)
 *
 * What counts as on-call or a day off comes from catalogue columns, so the
 * fixtures use names unlike the live ones. Flags are advisory: the last tests
 * show that a flagged month approves exactly like any other.
 */

const MANAGER = 'manager-1';
const EMP = 'emp-1';

const SHIFT = (sysId, name, extra = {}) => ({
  sys_id: sysId, name, active: true, oc_role: 'none',
  allow_weekday: true, allow_weekend_holiday: false, day_category: 'regular',
  color_hex: '#336699', ...extra,
});
const CAT = [
  SHIFT('day', 'Day shift'),
  SHIFT('off', 'Rest', { day_category: 'off' }),
  SHIFT('oncall', 'Standby', { allow_weekday: false, allow_weekend_holiday: true }),
  SHIFT('co', 'Comp day', { oc_role: 'consumes_co', day_category: 'holiday' }),
];

const dayRow = (date, shift) => ({ sys_id: 'd-' + date, u_user: EMP, u_date: date, u_shift_type: shift });
const range = (from, to, shift) => {
  const out = [];
  for (let d = from; d <= to; d++) out.push(dayRow('2026-10-' + String(d).padStart(2, '0'), shift));
  return out;
};
const sum = (year, month, amount, currency = 'AAA') => ({
  sys_id: `s-${year}-${month}`, u_user: EMP, u_period_type: 'month', u_year: year, u_month: month,
  u_shift_type: 'day', u_count: 1, u_amount: amount, u_rate_snapshot: amount, u_currency: currency,
});

const seed = (extra = {}) => ({
  cat: CAT,
  sys_user: [{ sys_id: EMP, manager: MANAGER, active: true }],
  lock: [{ sys_id: 'ts-1', u_user: EMP, u_year: 2026, u_month: 10, status: 'submitted' }],
  day: [], sum: [],
  ...extra,
});

const detail = (s, options = {}) =>
  runManagerServer({ user: MANAGER, seed: s, options,
    input: { action: 'loadDetail', userId: EMP, year: 2026, month: 9 } }).data;
const kinds = (d) => Array.from(d.detail.flags).map((f) => f.kind).sort();

describe('SP-182: on-call days', () => {
  test('flagged at the threshold, with the count and dates as evidence', () => {
    const d = detail(seed({ day: range(3, 8, 'oncall') }), { variance_oncall_days: '6' });
    const f = d.detail.flags.find((x) => x.kind === 'oncall');
    assert.ok(f, 'on-call flag raised');
    assert.match(f.evidence, /6 on-call days/);
    assert.match(f.evidence, /3, 4, 5, 6, 7, 8/);
  });

  test('one day short of the threshold is not flagged', () => {
    assert.deepEqual(kinds(detail(seed({ day: range(3, 7, 'oncall') }), { variance_oncall_days: '6' })), []);
  });

  test('on-call is read from the catalogue flags, not the name', () => {
    const cat = CAT.map((c) => (c.sys_id === 'oncall' ? { ...c, name: 'Day shift copy' } : c));
    const d = detail(seed({ cat, day: range(3, 8, 'oncall') }), { variance_oncall_days: '6' });
    assert.ok(d.detail.flags.some((x) => x.kind === 'oncall'));
  });
});

describe('SP-182: long run without a day off', () => {
  test('flagged with the span as evidence', () => {
    const d = detail(seed({ day: range(5, 16, 'day') }), { variance_max_run_days: '10' });
    const f = d.detail.flags.find((x) => x.kind === 'run');
    assert.ok(f);
    assert.match(f.evidence, /12 days in a row, 5 Oct to 16 Oct/);
  });

  test('a day off breaks the run', () => {
    const days = [...range(5, 9, 'day'), dayRow('2026-10-10', 'off'), ...range(11, 15, 'day')];
    assert.deepEqual(kinds(detail(seed({ day: days }), { variance_max_run_days: '10' })), []);
  });

  test('a day with nothing logged breaks the run', () => {
    const days = [...range(5, 9, 'day'), ...range(11, 15, 'day')];
    assert.deepEqual(kinds(detail(seed({ day: days }), { variance_max_run_days: '6' })), []);
  });
});

describe('SP-182: cost against the trailing average', () => {
  const history = (cur, prior = [100, 100, 100]) => seed({
    sum: [sum(2026, 10, cur), sum(2026, 9, prior[0]), sum(2026, 8, prior[1]), sum(2026, 7, prior[2])],
  });

  test('well above the average is flagged, per currency, with both figures', () => {
    const f = detail(history(150)).detail.flags.find((x) => x.kind === 'cost');
    assert.ok(f);
    assert.match(f.evidence, /AAA 150 against an average of AAA 100 \(\+50%\) over the 3 prior months/);
  });

  test('inside the threshold, or below the average, is not flagged', () => {
    assert.deepEqual(kinds(detail(history(110))), []);
    assert.deepEqual(kinds(detail(history(40))), []);
  });

  test('the threshold and the window come from options', () => {
    assert.ok(detail(history(110), { variance_cost_pct: '5' }).detail.flags.some((x) => x.kind === 'cost'));
    // only one prior month in the window: 100 vs 100 is no increase
    assert.deepEqual(kinds(detail(history(150, [100, 900, 900]), { variance_baseline_months: '1' })), ['cost']);
    assert.deepEqual(kinds(detail(history(150, [150, 900, 900]), { variance_baseline_months: '1' })), []);
  });

  test('no history means no flag, not a variance against nothing', () => {
    assert.deepEqual(kinds(detail(seed({ sum: [sum(2026, 10, 500)] }))), []);
  });

  test('with pay hidden there is no cost flag and no money anywhere in the flags', () => {
    const d = detail(history(500), { show_pay_amounts: false });
    assert.deepEqual(kinds(d), []);
    assert.doesNotMatch(JSON.stringify(d.detail.flags), /AAA|\d{3}/);
  });
});

describe('SP-182: flags are advisory', () => {
  test('a flagged month is approved exactly like an unflagged one', () => {
    const s = seed({ day: range(5, 16, 'day') });
    assert.ok(detail(s, { variance_max_run_days: '10' }).detail.flags.length > 0, 'precondition: flagged');
    const r = runManagerServer({
      user: MANAGER, seed: s, options: { variance_max_run_days: '10' },
      input: { action: 'approve', userId: EMP, year: 2026, month: 9 },
    });
    assert.ok(!r.data.actionError, r.data.actionError);
    assert.equal(r.tables[TABLES.lock][0].status, 'approved');
  });

  test('junk thresholds fall back to the defaults rather than disabling or flooding the flags', () => {
    const d = detail(seed({ day: range(5, 8, 'day') }), { variance_max_run_days: 'abc', variance_oncall_days: '-3' });
    assert.deepEqual(kinds(d), []);
  });
});

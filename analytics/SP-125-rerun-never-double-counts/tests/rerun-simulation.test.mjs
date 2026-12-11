// SP-125 / FR-X5 / AC-7: re-running never double-counts.
//
// Drives the real ShiftPayAggregator (Script Includes/, byte for byte) against the in-memory GlideRecord
// the unit tests use. The export reads its amounts from these summary rows, so if a re-run is safe here,
// the export's amounts are safe too. The export job itself is not in the repo; see rerun_repo_check.py.
//
//   node --test analytics/SP-125-rerun-never-double-counts/tests/rerun-simulation.test.mjs

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { loadScriptInclude } from '../../../testing/unit/load-script-include.mjs';
import { fakeGlide } from '../../../testing/unit/fake-glide.mjs';

const DAY_TABLE = 'x_1995110_shift_0_u_shift_submission';
const SUMMARY_TABLE = 'x_1995110_shift_0_shift_submission_summary';
const CATALOGUE_TABLE = 'x_1995110_shift_0_shift_type';
const USER = 'emp-1';
const OTHER = 'emp-2';

const CATALOGUE = [
  { sys_id: 'day', active: true, rate: '500', currency: 'INR' },
  { sys_id: 'oncall', active: true, rate: '1500', currency: 'INR' },
];

// August 2026. Logged: day x5 (3, 4, 6, 7, 31 Aug) and oncall x2 (5, 8 Aug).
// Month: day 5 x 500 = 2500, oncall 2 x 1500 = 3000, total 5500.
const AUGUST = [
  ['2026-08-03', 'day'], ['2026-08-04', 'day'], ['2026-08-05', 'oncall'], ['2026-08-06', 'day'],
  ['2026-08-07', 'day'], ['2026-08-08', 'oncall'], ['2026-08-31', 'day'],
];
const AUGUST_DATES = AUGUST.map(([d]) => d);
const AUGUST_TOTAL = 5500;

let seq = 0;
const logged = (user, date, shift) => ({ sys_id: `d${++seq}`, u_user: user, u_date: date, u_shift_type: shift });

function build(days = AUGUST.map(([d, s]) => logged(USER, d, s)), catalogue = CATALOGUE) {
  const tables = {
    [DAY_TABLE]: days,
    [CATALOGUE_TABLE]: catalogue.map((r) => ({ ...r })),
    [SUMMARY_TABLE]: [],
  };
  const sandbox = loadScriptInclude(['ShiftPayAggregator'], { GlideRecord: fakeGlide(tables) });
  const agg = new sandbox.ShiftPayAggregator({ userId: USER });
  return { agg, sandbox, tables };
}

// The rows an export would read, in a stable order and with every value as a string.
function snapshot(tables, user = USER) {
  return tables[SUMMARY_TABLE]
    .filter((r) => r.u_user === user)
    .map((r) => ({
      type: String(r.u_period_type),
      start: String(r.u_period_start),
      month: String(r.u_month),
      shift: String(r.u_shift_type),
      count: String(r.u_count),
      rate: String(r.u_rate_snapshot),
      amount: String(r.u_amount),
      currency: String(r.u_currency),
    }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

const monthRows = (tables) => tables[SUMMARY_TABLE].filter((r) => r.u_period_type === 'month' && r.u_user === USER);
const weekRows = (tables) => tables[SUMMARY_TABLE].filter((r) => r.u_period_type === 'week' && r.u_user === USER);
const total = (rows) => rows.reduce((sum, r) => sum + Number(r.u_amount), 0);

describe('a re-run leaves the summary exactly as the first run left it', () => {
  test('two runs over the same dates give identical rows', () => {
    const { agg, tables } = build();
    agg.recompute(AUGUST_DATES);
    const first = snapshot(tables);
    agg.recompute(AUGUST_DATES);
    assert.deepEqual(snapshot(tables), first);
  });

  test('five re-runs give the same rows as one (AC-7: "re-running never double-counts")', () => {
    const once = build();
    once.agg.recompute(AUGUST_DATES);
    const expected = snapshot(once.tables);

    const many = build();
    for (let i = 0; i < 5; i++) many.agg.recompute(AUGUST_DATES);
    assert.deepEqual(snapshot(many.tables), expected);
  });

  test('a re-run for one user leaves another user\'s rows untouched', () => {
    const days = AUGUST.map(([d, s]) => logged(USER, d, s)).concat([logged(OTHER, '2026-08-03', 'day')]);
    const { agg, sandbox, tables } = build(days);
    const otherAgg = new sandbox.ShiftPayAggregator({ userId: OTHER });
    otherAgg.recompute(['2026-08-03']);
    const otherBefore = snapshot(tables, OTHER);
    agg.recompute(AUGUST_DATES);
    agg.recompute(AUGUST_DATES);
    assert.deepEqual(snapshot(tables, OTHER), otherBefore);
  });
});

describe('the amounts an export reads', () => {
  test('month rows carry the day count and the amount for each shift type', () => {
    const { agg, tables } = build();
    agg.recompute(AUGUST_DATES);
    const byShift = Object.fromEntries(monthRows(tables).map((r) => [r.u_shift_type, r]));
    assert.equal(byShift.day.u_count, 5);
    assert.equal(byShift.day.u_amount, 2500);
    assert.equal(byShift.oncall.u_count, 2);
    assert.equal(byShift.oncall.u_amount, 3000);
    assert.equal(total(monthRows(tables)), AUGUST_TOTAL);
  });

  test('summing every period row double-counts; summing month rows does not (FR-X5)', () => {
    const { agg, tables } = build();
    agg.recompute(AUGUST_DATES);
    assert.equal(total(monthRows(tables)), AUGUST_TOTAL);
    assert.equal(total(weekRows(tables)), AUGUST_TOTAL, 'week rows add up to the same money as the month');
    assert.equal(total(monthRows(tables).concat(weekRows(tables))), 2 * AUGUST_TOTAL,
      'the naive all-rows sum is exactly double: this is the failure the export filter guards against');
  });

  test('clipped week rows for a month add up to the month total (SP-125 clipping)', () => {
    const { agg, tables } = build();
    agg.recompute(AUGUST_DATES);
    // 31 Aug is in the week of Mon 31 Aug, which is clipped to the August part of it.
    const augWeeks = weekRows(tables).filter((r) => r.u_month === 8);
    assert.equal(total(augWeeks), AUGUST_TOTAL);
    assert.ok(augWeeks.every((r) => r.u_period_start <= '2026-08-31'), 'no week starts after the month');
  });
});

describe('a re-run after the source changes', () => {
  test('a removed day leaves no stale row behind', () => {
    const { agg, tables } = build();
    agg.recompute(AUGUST_DATES);
    // Remove the only two oncall days, then re-run over the same dates.
    tables[DAY_TABLE] = tables[DAY_TABLE].filter((r) => r.u_shift_type !== 'oncall');
    agg.recompute(AUGUST_DATES);
    assert.equal(monthRows(tables).some((r) => r.u_shift_type === 'oncall'), false,
      'an oncall row would be a double count of days that no longer exist');
    assert.equal(total(monthRows(tables)), 2500);
  });

  test('a changed day is counted once, under its new shift type', () => {
    const { agg, tables } = build();
    agg.recompute(AUGUST_DATES);
    const row = tables[DAY_TABLE].find((r) => r.u_date === '2026-08-05');
    row.u_shift_type = 'day';
    agg.recompute(AUGUST_DATES);
    const byShift = Object.fromEntries(monthRows(tables).map((r) => [r.u_shift_type, r]));
    assert.equal(byShift.day.u_count, 6);
    assert.equal(byShift.oncall.u_count, 1);
    // The money moves with the shift type: 6 day x 500 + 1 oncall x 1500 = 4500, not 5500.
    assert.equal(total(monthRows(tables)), 4500);
  });

  // The ticket says amounts stay on the summary snapshot. The aggregator reprices a period at the
  // catalogue's current rate on every recompute, by design (aggregator.test.mjs: "a rate change is
  // snapshotted on the next recompute"). Both cannot hold for a month already exported. This test
  // states the ticket's expectation, so it is a known gap, not a pass.
  test('a re-run after a rate change keeps the amounts on the original snapshot', {
    todo: 'Open question: the aggregator reprices a past month at today\'s rate on recompute (by design, ' +
      'aggregator.test.mjs). SP-125 says amounts stay on the snapshot. Decide which governs an exported month.',
  }, () => {
    const { agg, tables } = build();
    agg.recompute(AUGUST_DATES);
    tables[CATALOGUE_TABLE].find((r) => r.sys_id === 'day').rate = '600';
    agg.recompute(AUGUST_DATES);
    const day = monthRows(tables).find((r) => r.u_shift_type === 'day');
    assert.equal(day.u_amount, 2500, 'the exported amount should not move when the catalogue rate moves');
  });
});

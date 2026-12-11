import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loadScriptInclude } from '../../../testing/unit/load-script-include.mjs';
import { fakeGlide } from '../../../testing/unit/fake-glide.mjs';

/**
 * SP-75 — re-aggregate a deactivated shift type at its snapshot rate.
 *
 *   node --test analytics/SP-75-snapshot-rate/tests/snapshot-rate.test.mjs
 *
 * Jira SP-75 (Done, 2026-11-02): the admin approved that logged shifts keep their applicable rate
 * after the shift type is deactivated; deactivation prevents future use only.
 *
 * Tests marked `todo` are open divergences. node --test reports them as TODO and does not fail the run,
 * so each stays visible until the code or the business rule is settled and the marker is removed.
 */

const USER = 'emp-1';
const DATE = '2026-10-10';

function instance(catalogue) {
  const tables = {
    day: [
      { sys_id: 'd1', u_user: USER, u_date: '2026-10-08', u_shift_type: 'oncall' },
      { sys_id: 'd2', u_user: USER, u_date: '2026-10-09', u_shift_type: 'oncall' },
      { sys_id: 'd3', u_user: USER, u_date: '2026-10-10', u_shift_type: 'oncall' },
    ],
    cat: catalogue.map((r) => ({ ...r })),
    sum: [],
  };
  const { ShiftPayAggregator } = loadScriptInclude(['ShiftPayAggregator'], { GlideRecord: fakeGlide(tables) });
  const recompute = () =>
    new ShiftPayAggregator({ userId: USER, dayTable: 'day', summaryTable: 'sum', catalogTable: 'cat' })
      .recompute([DATE]);
  const month = () => tables.sum.find((r) => r.u_period_type === 'month' && r.u_shift_type === 'oncall');
  return { tables, recompute, month };
}

const ONCALL = { sys_id: 'oncall', active: true, rate: '1500', currency: 'INR' };
const DAY = { sys_id: 'day', active: true, rate: '500', currency: 'INR' };

describe('SP-75: what already holds', () => {
  test('control: an unchanged rate is priced at the catalogue rate', () => {
    const i = instance([DAY, ONCALL]);
    i.recompute();
    assert.equal(i.month().u_rate_snapshot, '1500');
    assert.equal(i.month().u_amount, 4500);
  });

  test('approved rule: a deactivated type with an unchanged rate keeps its rate', () => {
    const i = instance([DAY, ONCALL]);
    i.recompute();
    i.tables.cat[1].active = false;
    i.recompute();
    assert.equal(i.month().u_rate_snapshot, '1500');
    assert.equal(i.month().u_amount, 4500);
  });

  test('design: a rate change while active is re-snapshotted on the next recompute', () => {
    const i = instance([DAY, ONCALL]);
    i.recompute();
    i.tables.cat[1].rate = '600';
    i.recompute();
    assert.equal(i.month().u_rate_snapshot, '600');
    assert.equal(i.month().u_amount, 1800);
  });

  test('SP-80: a catalogue row deleted outright keeps the snapshot on the row being replaced', () => {
    const i = instance([DAY, ONCALL]);
    i.recompute();
    i.tables.cat = i.tables.cat.filter((r) => r.sys_id !== 'oncall');
    i.recompute();
    assert.equal(i.month().u_rate_snapshot, '1500');
    assert.equal(i.month().u_amount, 4500);
  });

  test('a genuine zero snapshot stays zero, it is not confused with a missing one', () => {
    const i = instance([DAY, ONCALL]);
    i.recompute();
    i.tables.cat = i.tables.cat.filter((r) => r.sys_id !== 'oncall');
    i.tables.sum.forEach((r) => { r.u_rate_snapshot = '0'; });
    i.recompute();
    assert.equal(i.month().u_amount, 0);
  });
});

describe('SP-75: open divergences (todo)', () => {
  test('approved rule: a deactivated type whose rate also changed keeps the rate it was worked at',
    { todo: 'SP-75 divergence (scenario S4): the rate map prices a deactivated type at the CURRENT catalogue rate, so 600 is written instead of 1500. The approved rule says deactivation must not change amounts already worked. Needs a decision on whether a rate change and a deactivation are one case.' },
    () => {
      const i = instance([DAY, ONCALL]);
      i.recompute();
      i.tables.cat[1].active = false;
      i.tables.cat[1].rate = '600';
      i.recompute();
      assert.equal(i.month().u_rate_snapshot, '1500');
      assert.equal(i.month().u_amount, 4500);
    });

  test('a missing snapshot on a deleted type is not recorded as a real zero rate',
    { todo: 'SP-75 divergence (scenario S6, raised in the Jira comment by Geetha Nallamada): the row is deleted and its old snapshot is null, so the rate silently becomes 0 and is saved as the new snapshot. Should refuse or flag instead. The ticket does not say which.' },
    () => {
      const i = instance([DAY, ONCALL]);
      i.recompute();
      i.tables.cat = i.tables.cat.filter((r) => r.sys_id !== 'oncall');
      i.tables.sum.forEach((r) => { r.u_rate_snapshot = null; });
      i.recompute();
      assert.notEqual(i.month().u_rate_snapshot, '0');
    });

  test('a non-numeric catalogue rate does not write NaN into the payroll amount',
    { todo: 'SP-75 divergence (scenario S8): parseFloat("abc") gives NaN and the amount is stored as NaN. No guard in the Script Include. Fix belongs with the rate field validation, not the aggregator alone.' },
    () => {
      const i = instance([DAY, { ...ONCALL, rate: 'abc' }]);
      i.recompute();
      assert.ok(Number.isFinite(i.month().u_amount), `amount was ${i.month().u_amount}`);
    });
});

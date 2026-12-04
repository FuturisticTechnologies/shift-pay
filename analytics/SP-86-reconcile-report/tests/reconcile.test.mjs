import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildSeed, reconcile, naiveAllPeriods, oracle, REPORTEES } from '../reconcile.mjs';

/**
 * SP-86 — report totals reconcile with the Manager Approval widget for August.
 *
 *   node --test analytics/SP-86-reconcile-report/tests/reconcile.test.mjs
 *
 * Jira SP-86 (Done, 2026-09-03). The closing comment says the report and the widget agree to the rupee
 * for August across four reportees, because both read the summary snapshot rather than live catalogue
 * rates, and that a first attempt was out by about double until the period filter was applied.
 *
 * These tests run the real server scripts. They do not assert any figure the widgets have not produced.
 */

describe('SP-86: the two widgets agree for August', () => {
  const r = reconcile();

  test('both server scripts run without error', () => {
    assert.deepEqual(r.reportErrors, []);
    assert.deepEqual(r.managerErrors, []);
  });

  test('each reportee: money agrees across the manager widget, the report and the oracle', () => {
    for (const p of r.perReportee) {
      assert.ok(p.moneyAgrees, `${p.reportee}: manager ${JSON.stringify(p.mgrMoney)}, report ${JSON.stringify(p.repMoney)}, oracle ${JSON.stringify(p.oracleMoney)}`);
    }
  });

  test('each reportee: shift counts agree across the manager widget, the report and the oracle', () => {
    for (const p of r.perReportee) {
      assert.ok(p.shiftsAgree, `${p.reportee}: manager ${p.mgrShifts}, report ${p.repShifts}, oracle ${p.oracleShifts}`);
    }
  });

  test('the team total agrees, in rupees, with the oracle', () => {
    assert.deepEqual(r.team.repMoney, { INR: 30100 });
    assert.deepEqual(r.team.mgrMoney, { INR: 30100 });
    assert.ok(r.team.moneyAgrees);
  });

  test('the team shift count agrees', () => {
    assert.deepEqual(r.team.shifts, { mgr: 41, rep: 41, oracle: 41 });
  });

  test('the report is single-currency for August, so it shows a rupee figure rather than a mixed list', () => {
    assert.equal(r.reportMixed, false);
  });

  test('a deactivated shift type is paid at its snapshot in both widgets (SP-75 interaction)', () => {
    const chen = r.perReportee.find((p) => p.reportee === 'Chen');
    assert.equal(chen.repMoney.INR, chen.oracleMoney.INR);
    assert.ok(chen.oracleMoney.INR >= 1600);
  });
});

describe('SP-86: the check can tell a double count from a correct total', () => {
  test('the naive all-periods sum is not the oracle, so a period-filter regression would fail the check', () => {
    const seed = buildSeed();
    const naive = naiveAllPeriods(seed);
    const truth = Object.values(oracle(seed)).reduce((acc, u) => acc + (u.amounts.INR || 0), 0);
    assert.equal(truth, 30100);
    assert.equal(naive.amounts.INR, 60200);
    assert.notEqual(naive.amounts.INR, truth);
  });
});

describe('SP-86: the "cannot drift" claim holds when a catalogue rate moves after aggregation', () => {
  test('changing live catalogue rates does not change either widget total', () => {
    const seed = buildSeed();
    seed.cat = seed.cat.map((c) => (c.sys_id === 'day' ? { ...c, rate: '900' } : c.sys_id === 'oncall' ? { ...c, rate: '2000' } : c));
    const r = reconcile(seed);
    assert.deepEqual(r.team.repMoney, { INR: 30100 });
    assert.deepEqual(r.team.mgrMoney, { INR: 30100 });
    assert.ok(r.team.moneyAgrees);
  });

  test('removing a catalogue row after aggregation does not change either widget total', () => {
    const seed = buildSeed();
    seed.cat = seed.cat.filter((c) => c.sys_id !== 'legacy');
    const r = reconcile(seed);
    assert.deepEqual(r.team.repMoney, { INR: 30100 });
    assert.deepEqual(r.team.mgrMoney, { INR: 30100 });
  });
});

describe('SP-86: the reportee set is the one the check expects', () => {
  test('all four reportees appear in both widgets', () => {
    const r = reconcile();
    assert.equal(r.perReportee.length, REPORTEES.length);
    for (const p of r.perReportee) {
      assert.ok(p.mgrShifts !== null, `${p.reportee} missing from the manager widget`);
      assert.ok(p.repShifts !== null, `${p.reportee} missing from the report`);
    }
  });
});

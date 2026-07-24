import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadScriptInclude, plain } from './load-script-include.mjs';
import { fakeGlide } from './fake-glide.mjs';

/**
 * Drill-through from the reports. SP-291.
 *
 * input.person is a request, not an instruction: it narrows the report only to
 * someone the resolved scope already covers, and the link is offered only for a
 * direct reportee.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ME = 'unit-test-user';

function run(input, options = {}, hasOrgRole = false) {
  const people = [
    { sys_id: ME, name: 'The Manager', active: true },
    { sys_id: 'rep-1', manager: ME, active: true, name: 'Report One' },
    { sys_id: 'rep-2', manager: ME, active: true, name: 'Report Two' },
    { sys_id: 'stranger', manager: 'someone-else', active: true, name: 'Stranger' },
  ];
  const sum = [];
  for (const u of ['rep-1', 'rep-2', 'stranger', ME]) {
    sum.push({ sys_id: 'm-' + u, u_user: u, u_period_type: 'month', u_period_start: '2026-10-01',
      u_year: 2026, u_month: 10, u_shift_type: 'day', u_count: 3, u_rate_snapshot: 100,
      u_amount: 300, u_currency: 'GBP' });
  }
  const data = {};
  const sandbox = loadScriptInclude(
    ['ShiftPayMoney', 'ShiftPayCalendarRules', 'ShiftPayEntitlements', 'ShiftPayFeatures'],
    {
      GlideRecord: fakeGlide({
        sys_user: people,
        x_1995110_shift_0_monthly_timesheet: [],
        x_1995110_shift_0_shift_submission_summary: sum,
        x_1995110_shift_0_shift_type: [{ sys_id: 'day', active: true, name: 'Day', rate: '100',
          currency: 'GBP', day_category: 'regular', allow_weekday: '1' }],
      }),
      GlideDateTime: function () {
        this.getYearLocalTime = () => 2026;
        this.getMonthLocalTime = () => 10;
        this.getDayOfMonthLocalTime = () => 15;
      },
      data,
      options: { enable_co_entitlement: false, ...options },
      input: { year: 2026, month: 9, scope: 'team', ...input },
    }
  );
  sandbox.gs.hasRole = () => hasOrgRole;
  const file = path.join(ROOT, 'Reporting UI Widget', 'widget.server-script.js');
  vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file });
  return plain(data);
}

describe('SP-291: focusing on one person', () => {
  test('a reportee narrows every figure to that person', () => {
    const d = run({ person: 'rep-1' });
    assert.equal(d.focus.name, 'Report One');
    assert.equal(d.totals.shifts, 3);
    assert.equal(d.showTeam, false);
  });

  test('someone outside the scope is ignored, never widened to', () => {
    const d = run({ person: 'stranger' });
    assert.equal(d.focus, null);
    assert.equal(d.totals.shifts, 6);   // still just the two reportees
  });

  test('the me scope only ever focuses on yourself', () => {
    assert.equal(run({ scope: 'me', person: 'rep-1' }).focus, null);
    assert.equal(run({ scope: 'me', person: ME }).focus.userId, ME);
  });

  test('a person who does not exist is ignored', () => {
    assert.equal(run({ person: 'nobody' }).focus, null);
  });

  test('without the org role the org scope falls back, so focus cannot reach a stranger', () => {
    const d = run({ scope: 'org', person: 'stranger' });
    assert.equal(d.scope, 'me');
    assert.equal(d.focus, null);
  });
});

describe('SP-291: links to the approvals page', () => {
  test('only direct reportees are reviewable, and the page id comes from the option', () => {
    const d = run({}, { manager_page_id: 'approvals' });
    assert.equal(d.managerPage, 'approvals');
    assert.ok(d.team.length > 0);
    assert.ok(d.team.every((p) => p.canReview));
    assert.equal(d.canOpenQueue, true);
  });

  test('an empty or unsafe page id switches the links off', () => {
    for (const bad of ['', 'x" onclick="y', '../admin']) {
      const d = run({}, { manager_page_id: bad });
      assert.equal(d.managerPage, '');
      assert.ok(d.team.every((p) => !p.canReview));
      assert.equal(d.canOpenQueue, false);
    }
  });

  test('window rows carry a 0-indexed year and month for the link', () => {
    const d = run({});
    const last = d.approval.months[d.approval.months.length - 1];
    assert.deepEqual([last.year, last.month], [2026, 9]);
  });
});

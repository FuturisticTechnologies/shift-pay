import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

/**
 * Reporting export. SP-290.
 *
 * Runs the real client script against stubs. $timeout never fires, which is
 * exactly the CDN-blocked case: no chart is ever drawn.
 */

const SRC = fs.readFileSync(path.join(
  path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'Reporting UI Widget', 'widget.clientscript.js'), 'utf8');

function controller(over = {}) {
  const api = {};
  const win = { navigator: {}, location: { search: '' } };
  const ctx = vm.createContext({
    api, window: win, document: { querySelector: () => null }, Math, Number, String, Date, Array, JSON, Object
  });
  vm.runInContext(SRC, ctx);
  const data = Object.assign({
    scope: 'team', year: 2026, month: 8, trendMonths: 3, hasData: true, showPay: true,
    showTeam: true, coEnabled: true, exportEnabled: true, mixedCurrency: false,
    totals: { shifts: 10 },
    trend: [
      { label: 'Jul 2026', shifts: 4, onCall: 1, people: 2, amounts: [{ currency: 'INR', amount: 400 }] },
      { label: 'Aug 2026', shifts: 6, onCall: 2, people: 2, amounts: [{ currency: 'USD', amount: 90 }] }
    ],
    mix: [], team: [], activity: { months: [], rows: [] },
    approval: { months: [{ label: 'Aug 2026', submitLag: null, decisionLag: 2, submitted: 0, approved: 1, rejected: 0 }] },
    co: null
  }, over);
  const c = { options: {}, data, server: { get: () => ({ then() {} }) } };
  api.controller.call(c, { $on() {}, $watch() {}, $evalAsync(fn) { fn(); } }, [{ querySelector: () => null, addEventListener() {} }], () => {});
  return c;
}

describe('SP-290: report export', () => {
  test('the CSV is the paired table: same columns and rows', () => {
    const c = controller();
    const lines = c.exportCsv('trend').split('\r\n');
    assert.equal(lines[0], 'Month,Shifts,On-call,People,Cost (INR),Cost (USD)');
    assert.equal(lines.length, 3);
    assert.equal(lines[1], 'Jul 2026,4,1,2,400,');
    assert.equal(lines[2], 'Aug 2026,6,2,2,,90');
  });

  test('currencies are separate columns, never one summed column', () => {
    const csv = controller().exportCsv('trend');
    assert.doesNotMatch(csv.split('\r\n')[0], /Cost,|,Cost$/);
    assert.doesNotMatch(csv, /,490/);
  });

  test('no money columns at all when pay is hidden', () => {
    const c = controller({ showPay: false, trend: [{ label: 'Jul 2026', shifts: 4, onCall: 1, people: 2 }] });
    assert.equal(c.exportCsv('trend').split('\r\n')[0], 'Month,Shifts,On-call,People');
  });

  test('the me scope drops the People column, as the table does', () => {
    const c = controller({ showTeam: false, showPay: false,
      trend: [{ label: 'Jul 2026', shifts: 4, onCall: 1 }] });
    assert.equal(c.exportCsv('trend').split('\r\n')[0], 'Month,Shifts,On-call');
  });

  test('an unmeasured lag stays blank rather than becoming 0', () => {
    const rows = controller().exportCsv('timeliness').split('\r\n');
    assert.equal(rows[1], 'Aug 2026,,2,0,1,0');
  });

  test('CDN blocked: no PNG is offered, CSV still is', () => {
    const c = controller();
    assert.equal(c.canPng(), false);
    assert.ok(c.exportCsv('trend').length > 0);
  });

  test('the file name carries report, scope, month and span', () => {
    const c = controller();
    assert.equal(c.exportName('csv'), 'shiftpay-trend-team-2026-09-3m.csv');
  });

  test('export switched off offers nothing', () => {
    assert.equal(controller({ exportEnabled: false }).canPng(), false);
  });
});

describe('SP-291: drill-through links', () => {
  test('the URL month is 1-indexed and the user is encoded', () => {
    const c = controller({ managerPage: 'manager_approval' });
    assert.equal(c.reviewUrl('abc 1', 2026, 8), '?id=manager_approval&month=2026-09&review=abc%201');
    assert.equal(c.reviewUrl('', 2026, 0), '?id=manager_approval&month=2026-01');
  });

  test('no approvals page configured means no link', () => {
    assert.equal(controller({ managerPage: '' }).reviewUrl('u1', 2026, 8), '');
  });
});

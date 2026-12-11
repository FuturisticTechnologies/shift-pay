import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

/**
 * Manager Approval CSV export. SP-286.
 *
 * Runs the real client script against stubs and checks what the file would
 * hold: it follows the visible rows, never adds across currencies, carries no
 * money when pay is hidden, and defuses spreadsheet formulas.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = fs.readFileSync(
  path.join(ROOT, 'Manager Approval UI Widget', 'widget.clientscript.js'), 'utf8'
);

function controller(data) {
  const api = {};
  const win = {
    location: { search: '', pathname: '/x', hash: '' },
    history: { replaceState() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: {}
  };
  const ctx = vm.createContext({
    api, window: win, URLSearchParams,
    document: { getElementById: () => null, body: {}, activeElement: null },
    Blob: function () {}, Math, Number, String, Date, Array, JSON
  });
  vm.runInContext(SRC, ctx);
  const c = { options: {}, data, server: { get: () => ({ then() {} }) } };
  const scope = { $on() {}, $watch() {} };
  const el = [{ addEventListener() {}, querySelectorAll: () => [] }];
  api.controller.call(c, scope, el, (fn) => fn);
  return c;
}

const base = () => ({
  year: 2026, month: 7, userId: 'm1', showPay: true, exportEnabled: true,
  weekdaysInMonth: 21, months: [{ year: 2026, month: 7, label: 'August 2026' }],
  counts: {}, rows: []
});

const row = (over) => Object.assign({
  userId: 'u1', name: 'Asha Rao', employeeId: 'E1', status: 'submitted',
  statusLabel: 'Submitted', weekdaysLogged: 20, canAction: true,
  mix: [{ shiftId: 'a', name: 'US', count: 18 }],
  totalAmounts: [{ currency: 'INR', amount: 1800 }],
  submittedOn: '2026-08-31', actionedOn: ''
}, over);

describe('CSV export', () => {
  test('one line per visible row, filter and search respected', () => {
    const d = base();
    d.rows = [row({}), row({ userId: 'u2', name: 'Ben', status: 'approved', statusLabel: 'Approved' })];
    const c = controller(d);
    c.statusFilter = 'approved';
    c.recalc();
    const lines = c.buildCsv().split('\r\n');
    assert.equal(lines.length, 2);
    assert.match(lines[1], /^Ben,/);
  });

  test('currencies get separate columns and are never summed', () => {
    const d = base();
    d.rows = [
      row({}),
      row({ userId: 'u2', name: 'Cy', totalAmounts: [{ currency: 'USD', amount: 50 }] })
    ];
    const lines = controller(d).buildCsv().split('\r\n');
    assert.match(lines[0], /Total pay \(INR\),Total pay \(USD\)/);
    assert.match(lines[1], /,1800,,/);
    assert.match(lines[2], /,,50,/);
  });

  test('no money column when pay is hidden', () => {
    const d = base();
    d.showPay = false;
    d.rows = [row({ totalAmounts: undefined })];
    assert.doesNotMatch(controller(d).buildCsv(), /Total pay/);
  });

  test('cells that start like formulas are defused and quotes escaped', () => {
    const d = base();
    d.rows = [row({ name: '=HYPERLINK("x")' })];
    const line = controller(d).buildCsv().split('\r\n')[1];
    assert.ok(line.startsWith('"\'=HYPERLINK(""x"")"'));
  });
});

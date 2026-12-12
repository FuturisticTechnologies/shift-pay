import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

/**
 * Manager Approval compact (phone) layout. SP-288.
 *
 * The controller follows the 767px media query, the card menu reuses the
 * table's own actions, and the template swaps table for cards rather than
 * showing both.
 */

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'Manager Approval UI Widget');
const SRC = fs.readFileSync(path.join(DIR, 'widget.clientscript.js'), 'utf8');
const TEMPLATE = fs.readFileSync(path.join(DIR, 'widget.template.html'), 'utf8');
const STYLES = fs.readFileSync(path.join(DIR, 'widget.styles.scss'), 'utf8');

function controller(matches) {
  const api = {};
  let listener = null;
  const mq = {
    matches,
    addEventListener: (_t, fn) => { listener = fn; },
    removeEventListener() {}
  };
  const win = {
    location: { search: '', pathname: '/x', hash: '' },
    history: { replaceState() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: {},
    matchMedia: (q) => { win.queried = q; return mq; }
  };
  const ctx = vm.createContext({
    api, window: win, URLSearchParams,
    document: { getElementById: () => null, body: {}, activeElement: null },
    Math, Number, String, Date, Array, JSON
  });
  vm.runInContext(SRC, ctx);
  const data = {
    year: 2026, month: 7, userId: 'm1', showPay: true, weekdaysInMonth: 21,
    months: [{ year: 2026, month: 7, label: 'August 2026' }], counts: {},
    rows: [{ userId: 'u1', name: 'Asha', status: 'submitted', canAction: true }]
  };
  const c = { options: {}, data, server: { get: () => ({ then() {} }) } };
  const scope = { $on() {}, $watch() {}, $evalAsync: (fn) => fn() };
  const el = [{ addEventListener() {}, querySelectorAll: () => [] }];
  api.controller.call(c, scope, el, (fn) => fn);
  return { c, win, change: (m) => listener({ matches: m }) };
}

describe('SP-288: compact layout', () => {
  test('uses the same 767px breakpoint as the stylesheet', () => {
    const { c, win } = controller(true);
    assert.equal(win.queried, '(max-width: 767px)');
    assert.ok(STYLES.includes('@media (max-width: 767px)'));
    assert.equal(c.isCompact, true);
  });

  test('follows the query when the screen is resized, and closes any open menu', () => {
    const { c, change } = controller(false);
    assert.equal(c.isCompact, false);
    c.menuFor = 'u1';
    change(true);
    assert.equal(c.isCompact, true);
    assert.equal(c.menuFor, null);
  });

  test('menu toggles one card at a time and its actions close it', () => {
    const { c } = controller(true);
    const row = c.data.rows[0];
    c.toggleMenu(row);
    assert.equal(c.menuFor, 'u1');
    c.toggleMenu(row);
    assert.equal(c.menuFor, null);
    c.toggleMenu(row);
    c.menuApprove(row);
    assert.equal(c.menuFor, null);
  });

  test('template shows the table or the cards, never both', () => {
    assert.match(TEMPLATE, /class="shift-mgr__tablewrap" ng-if="!c\.isCompact"/);
    assert.match(TEMPLATE, /class="shift-mgr__cards" ng-if="c\.isCompact"/);
  });

  test('card pay figure is bound behind showPay, like the table column', () => {
    const card = TEMPLATE.slice(TEMPLATE.indexOf('shift-mgr__cards'));
    assert.match(card, /ng-if="c\.data\.showPay">\s*<dt>Total pay/);
  });
});

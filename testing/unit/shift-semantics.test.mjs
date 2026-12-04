import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loadScriptInclude } from './load-script-include.mjs';
import { fakeGlide } from './fake-glide.mjs';

/**
 * SP-37 — Shift semantics are data-driven and keyed by sys_id, exercised offline
 * against the real ShiftPayCalendarRules source.
 *
 *   node --test "testing/unit/*.test.mjs"
 *
 * Jira SP-37: "Display name and description become cosmetic; meaning moves into
 * catalogue columns so renaming a shift type changes no behaviour." The comment
 * on SP-37 names the property to protect: renaming a shift type in production
 * changes no behaviour.
 *
 *   AC-1  renaming or re-describing a shift type changes no allowed shift
 *   AC-2  meaning comes from the semantic columns, never from the name
 *   AC-3  catalogue validation is name-blind
 *   AC-4  configError sees active rows only, through the real catalogue query
 *
 * Fixture names are deliberately unlike the live catalogue. Note on AC-1: the
 * order of the allowed list follows the catalogue's name sort, so a rename can
 * reorder the list. The tests compare the sets keyed by sys_id, which is the
 * behaviour; the order is presentation.
 */

const CATALOGUE_TABLE = 'x_1995110_shift_0_shift_type';

const ROW = (sysId, name, ocRole, weekday, weekend, category) => ({
  sys_id: sysId,
  name,
  description: '',
  active: true,
  oc_role: ocRole,
  allow_weekday: weekday,
  allow_weekend_holiday: weekend,
  day_category: category,
  color_hex: '#123456',
  rate: 0,
  currency: '',
});

const CATALOGUE = [
  ROW('day', 'Day shift', 'none', true, false, 'regular'),
  ROW('leave', 'Leave', 'none', true, true, 'off'),
  ROW('oncall', 'On call', 'none', false, true, 'holiday'),
  ROW('co', 'Comp day', 'consumes_co', true, false, 'holiday'),
  ROW('oncall_co', 'On call + comp', 'grants_co', false, true, 'holiday'),
];

const THURSDAY = '2026-10-01';
const FRIDAY = '2026-10-02';
const SATURDAY = '2026-10-03';

function entitlementsWith(windows) {
  return {
    loadUnconsumed: () => windows,
    hasUnconsumedFor: (rows, dateKey) => rows.some((w) => dateKey >= w.start && dateKey <= w.end),
  };
}

function rules(catalogue, config = {}, globals = {}) {
  const { ShiftPayCalendarRules } = loadScriptInclude(['ShiftPayCalendarRules'], globals);
  return new ShiftPayCalendarRules({
    userId: 'emp-1',
    catalogue,
    entitlements: entitlementsWith([]),
    ...config,
  });
}

/** date -> sorted sys_ids allowed that day. Sorted, so only the set is compared. */
function allowedSets(r, dates) {
  const out = {};
  for (const d of dates) out[d] = Array.from(r.allowedForDate(d)).sort();
  return out;
}

const DATES = [THURSDAY, FRIDAY, SATURDAY];
const WINDOW = [{ start: THURSDAY, end: '2026-10-09' }];

describe('SP-37 AC-1: renaming or re-describing a shift type changes no behaviour', () => {
  test('renaming every shift type leaves the allowed shifts unchanged, with and without a CO window', () => {
    const renamed = CATALOGUE.map((r) => ({ ...r, name: 'Renamed ' + r.sys_id }));
    for (const windows of [[], WINDOW]) {
      const before = allowedSets(rules(CATALOGUE, { entitlements: entitlementsWith(windows) }), DATES);
      const after = allowedSets(rules(renamed, { entitlements: entitlementsWith(windows) }), DATES);
      assert.deepEqual(after, before);
    }
  });

  test('swapping the names of two shift types changes no behaviour', () => {
    const swapped = CATALOGUE.map((r) => {
      if (r.sys_id === 'day') return { ...r, name: 'Leave' };
      if (r.sys_id === 'leave') return { ...r, name: 'Day shift' };
      return r;
    });
    const before = allowedSets(rules(CATALOGUE, { entitlements: entitlementsWith(WINDOW) }), DATES);
    const after = allowedSets(rules(swapped, { entitlements: entitlementsWith(WINDOW) }), DATES);
    assert.deepEqual(after, before);
  });

  test('changing the description changes no behaviour', () => {
    const described = CATALOGUE.map((r) => ({ ...r, description: 'Any text at all' }));
    assert.deepEqual(
      allowedSets(rules(described), DATES),
      allowedSets(rules(CATALOGUE), DATES),
    );
  });

  test('renaming changes no validation outcome', () => {
    const renamed = CATALOGUE.map((r) => ({ ...r, name: 'Renamed ' + r.sys_id }));
    assert.equal(rules(renamed).configError(), '');
    assert.equal(rules(CATALOGUE).configError(), '');
  });
});

describe('SP-37 AC-2: meaning comes from the columns, never from the name', () => {
  test('a shift named "OC" with no role is an ordinary weekday shift', () => {
    const cat = [
      ROW('oc-named', 'OC', 'none', true, false, 'regular'),
      ROW('co', 'Comp day', 'consumes_co', true, false, 'holiday'),
    ];
    assert.ok(allowedSets(rules(cat), [THURSDAY])[THURSDAY].includes('oc-named'));
  });

  test('a shift named "Day shift" that carries the consumes_co role is governed as CO', () => {
    const cat = [
      ROW('co-named-day', 'Day shift', 'consumes_co', true, false, 'holiday'),
      ROW('leave', 'Leave', 'none', true, true, 'off'),
    ];
    const noWindow = allowedSets(rules(cat, { entitlements: entitlementsWith([]) }), [THURSDAY]);
    assert.equal(noWindow[THURSDAY].includes('co-named-day'), false, 'not offered without a window');

    const withWindow = allowedSets(rules(cat, { entitlements: entitlementsWith(WINDOW) }), [THURSDAY]);
    assert.equal(withWindow[THURSDAY].includes('co-named-day'), true, 'offered inside a window');
  });

  test('a shift named "Comp day" with no role is not CO and is offered as an ordinary shift', () => {
    const cat = [
      ROW('named-co', 'Comp day', 'none', true, false, 'regular'),
      ROW('co', 'Time in lieu', 'consumes_co', true, false, 'holiday'),
    ];
    const sets = allowedSets(rules(cat, { entitlements: entitlementsWith([]) }), [THURSDAY]);
    assert.ok(sets[THURSDAY].includes('named-co'));
    assert.equal(sets[THURSDAY].includes('co'), false);
  });

  test('the allow flags alone decide weekday and weekend availability', () => {
    const cat = [ROW('weekend-only', 'Weekday shift', 'none', false, true, 'holiday')];
    const sets = allowedSets(rules(cat), [THURSDAY, SATURDAY]);
    assert.equal(sets[THURSDAY].includes('weekend-only'), false);
    assert.equal(sets[SATURDAY].includes('weekend-only'), true);
  });
});

describe('SP-37 AC-3: catalogue validation is name-blind', () => {
  test('two consumes_co rows are flagged in either name order', () => {
    for (const [first, second] of [['Alpha', 'Zulu'], ['Zulu', 'Alpha']]) {
      const cat = [
        ROW('x', first, 'consumes_co', true, false, 'holiday'),
        ROW('y', second, 'consumes_co', true, false, 'holiday'),
        ROW('d', 'Day shift', 'none', true, false, 'regular'),
      ];
      assert.match(rules(cat).configError(), /2 have it/);
    }
  });

  test('a missing day category is flagged whatever the shift is called', () => {
    for (const name of ['Leave', 'Zzz', 'OC']) {
      const cat = [
        ROW('co', 'Comp day', 'consumes_co', true, false, 'holiday'),
        { ...ROW('m', name, 'none', true, false, ''), day_category: '' },
      ];
      assert.match(rules(cat).configError(), new RegExp('"' + name + '" is missing a day category'));
    }
  });

  test('a paid shift with no currency is flagged, not assumed (PC-2)', () => {
    const cat = [
      ROW('co', 'Comp day', 'consumes_co', true, false, 'holiday'),
      { ...ROW('paid', 'Day shift', 'none', true, false, 'regular'), rate: 10, currency: '' },
    ];
    assert.match(rules(cat).configError(), /has a rate but no currency/);
  });
});

describe('SP-37 AC-4: configError sees active rows only, through the real query', () => {
  function fromTable(rows) {
    const tables = { [CATALOGUE_TABLE]: rows.map((r) => ({ ...r })) };
    return rules(undefined, { catalogTable: CATALOGUE_TABLE }, { GlideRecord: fakeGlide(tables) });
  }

  test('an inactive row missing its day category is not flagged', () => {
    const r = fromTable([
      ROW('co', 'Comp day', 'consumes_co', true, false, 'holiday'),
      { ...ROW('retired', 'Old shift', 'none', true, false, ''), active: false },
    ]);
    assert.equal(r.configError(), '');
  });

  test('an active row missing its day category is flagged through the same query', () => {
    const r = fromTable([
      ROW('co', 'Comp day', 'consumes_co', true, false, 'holiday'),
      { ...ROW('live', 'Old shift', 'none', true, false, ''), active: true },
    ]);
    assert.match(r.configError(), /"Old shift" is missing a day category/);
  });
});

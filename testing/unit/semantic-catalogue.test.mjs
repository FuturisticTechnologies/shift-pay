import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loadScriptInclude, plain } from './load-script-include.mjs';
import { fakeGlide } from './fake-glide.mjs';

/**
 * SP-38 — Add the semantic catalogue columns, exercised offline against the real
 * ShiftPayCalendarRules source reading a catalogue table.
 *
 *   node --test "testing/unit/*.test.mjs"
 *
 * Jira SP-38: "oc_role, allow_weekday, allow_weekend_holiday, day_category and
 * color_hex. New columns on this application's tables are created without the
 * u_ prefix." The comment: "Pre-existing u_ fields keep their names."
 *
 *   AC-1  the rules read the five columns by their unprefixed names
 *   AC-2  boolean columns are read as true or false, whatever the stored form
 *   AC-3  a blank oc_role means 'none'; a blank allow flag means false
 *   AC-4  a u_-prefixed copy of a column is not read, and the banner says so
 *   AC-5  color_hex is read by its unprefixed name for the widget
 *
 * The catalogue is read through a fake GlideRecord, so these tests exercise the same
 * column names the instance query uses.
 */

const CATALOGUE_TABLE = 'x_1995110_shift_0_shift_type';
const THURSDAY = '2026-10-01';

function rulesFrom(rows, config = {}) {
  const tables = { [CATALOGUE_TABLE]: rows.map((r) => ({ ...r })) };
  const { ShiftPayCalendarRules } = loadScriptInclude(['ShiftPayCalendarRules'], {
    GlideRecord: fakeGlide(tables),
  });
  return new ShiftPayCalendarRules({
    catalogTable: CATALOGUE_TABLE,
    coEnabled: false,
    entitlements: { loadUnconsumed: () => [], hasUnconsumedFor: () => false },
    ...config,
  });
}

/** A fully specified row using the unprefixed column names. */
function row(overrides = {}) {
  return {
    sys_id: 'st-1',
    name: 'Day shift',
    active: true,
    rate: 0,
    currency: '',
    color_hex: '#1e3a8a',
    oc_role: 'none',
    allow_weekday: true,
    allow_weekend_holiday: false,
    day_category: 'regular',
    ...overrides,
  };
}

describe('SP-38 AC-1: the rules read the five columns by their unprefixed names', () => {
  test('every semantic column is read into the catalogue row', () => {
    const [shift] = rulesFrom([row({
      oc_role: 'grants_co',
      allow_weekday: true,
      allow_weekend_holiday: true,
      day_category: 'holiday',
      color_hex: '#9333ea',
    })]).catalogue();
    assert.equal(shift.oc_role, 'grants_co');
    assert.equal(shift.allow_weekday, true);
    assert.equal(shift.allow_weekend_holiday, true);
    assert.equal(shift.day_category, 'holiday');
    assert.equal(shift.color_hex, '#9333ea');
  });

  test('an unprefixed allow_weekday is what decides a weekday', () => {
    const r = rulesFrom([row({ allow_weekday: true, allow_weekend_holiday: false })]);
    assert.deepEqual(plain(r.allowedForDate(THURSDAY)), ['st-1']);
  });
});

describe('SP-38 AC-2: booleans are read as true or false', () => {
  for (const [stored, expected] of [
    [true, true], ['true', true], ['1', true], [1, true],
    [false, false], ['false', false], ['0', false], ['', false], [undefined, false],
  ]) {
    test(`an allow flag stored as ${JSON.stringify(stored)} reads as ${expected}`, () => {
      const [shift] = rulesFrom([row({ allow_weekday: stored })]).catalogue();
      assert.equal(shift.allow_weekday, expected);
    });
  }
});

describe('SP-38 AC-3: blank values take their defaults', () => {
  test('a blank oc_role reads as none', () => {
    const [shift] = rulesFrom([row({ oc_role: '' })]).catalogue();
    assert.equal(shift.oc_role, 'none');
  });

  test('a blank allow flag is not allowed anywhere', () => {
    const r = rulesFrom([
      row({ sys_id: 'st-blank', allow_weekday: '', allow_weekend_holiday: '' }),
      row({ sys_id: 'st-other', name: 'Other', allow_weekday: true }),
    ]);
    assert.deepEqual(plain(r.allowedForDate(THURSDAY)), ['st-other']);
  });

  test('a blank day_category is kept blank, so the banner names it rather than hiding it', () => {
    const r = rulesFrom([row({ day_category: '' })]);
    assert.match(r.configError(), /"Day shift" is missing a day category/);
  });
});

describe('SP-38 AC-4: a u_-prefixed copy is not read, and the banner says so', () => {
  test('u_oc_role, u_day_category and u_allow_weekday are ignored', () => {
    const [shift] = rulesFrom([{
      sys_id: 'st-prefixed', name: 'Day shift', active: true, rate: 0, currency: '',
      u_oc_role: 'consumes_co',
      u_day_category: 'holiday',
      u_allow_weekday: true,
    }]).catalogue();
    assert.equal(shift.oc_role, 'none', 'the prefixed role is not used');
    assert.equal(shift.day_category, '', 'the prefixed category is not used');
    assert.equal(shift.allow_weekday, false, 'the prefixed flag is not used');
  });

  test('a catalogue with only prefixed columns trips the configError banner', () => {
    const r = rulesFrom([{
      sys_id: 'st-prefixed', name: 'Day shift', active: true, rate: 0, currency: '',
      u_day_category: 'regular',
    }], { coEnabled: true });
    const banner = r.configError();
    assert.match(banner, /"Day shift" is missing a day category/);
    assert.match(banner, /no shift type has the "consumes_co" role/);
  });

  test('a u_-prefixed colour is not used as the chip colour', () => {
    const [shift] = rulesFrom([{
      sys_id: 'st-c', name: 'Day shift', active: true, rate: 0, currency: '',
      u_color_hex: '#ff0000', day_category: 'regular',
    }]).catalogue();
    assert.equal(shift.color_hex, '');
  });
});

describe('SP-38 AC-5: color_hex is read by its unprefixed name', () => {
  test('color_hex is read into the row the widget renders', () => {
    const [shift] = rulesFrom([row({ color_hex: '#15803d' })]).catalogue();
    assert.equal(shift.color_hex, '#15803d');
  });

  test('a blank colour is kept blank, not replaced with a default colour', () => {
    const [shift] = rulesFrom([row({ color_hex: '' })]).catalogue();
    assert.equal(shift.color_hex, '');
  });
});

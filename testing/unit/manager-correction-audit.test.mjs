import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runManagerServer, TABLES } from './load-manager-server.mjs';

/**
 * SP-27 / SP-29 acceptance criteria for the manager day correction, offline.
 *
 *   node --test "testing/unit/*.test.mjs"
 *
 * Jira SP-27 (subtask of SP-25) is "Write an audit row per correction":
 *   AC-1  each successful correction writes exactly one audit row
 *   AC-2  the row carries user, date, previous_shift, new_shift, reason,
 *         changed_by (the manager) and changed_on
 *   AC-3  the employee's own u_comment on the day is left untouched
 *   AC-4  a refused correction writes no audit row and changes no day
 *   AC-5  the reason is mandatory
 *   AC-6  only a submitted month may be corrected
 *   AC-7  the manager may only correct a direct reportee
 *   AC-8  the new shift must be one the employee could have logged that day
 *   AC-9  the employee's calendar detail shows the correction with its reason
 *
 * Fixture ids are readable words and the catalogue names are deliberately
 * unlike the live ones: the rules must branch on flags, never on names.
 */

const MANAGER = 'manager-1';
const EMPLOYEE = 'emp-1';
const OTHER_EMPLOYEE = 'emp-9';
const DATE = '2026-10-05'; // a Monday in October 2026
const OCT = { year: 2026, month: 9 }; // 0-indexed, as the widget takes it

const SHIFT = (sysId, name, extra = {}) => ({
  sys_id: sysId,
  name,
  active: true,
  oc_role: 'none',
  allow_weekday: true,
  allow_weekend_holiday: false,
  day_category: 'regular',
  color_hex: '#336699',
  ...extra,
});

// Mirrors a real catalogue: exactly one consumes_co row, as validateCatalogue
// requires when CO is enabled.
const CATALOGUE = [
  SHIFT('day', 'Day shift'),
  SHIFT('leave', 'Leave', { day_category: 'off' }),
  SHIFT('oncall', 'On call', { allow_weekday: false, allow_weekend_holiday: true }),
  SHIFT('co', 'Comp day', { oc_role: 'consumes_co', allow_weekday: true, day_category: 'holiday' }),
];

function seedFor({ status = 'submitted', comment = "Doctor's appointment" } = {}) {
  return {
    cat: CATALOGUE,
    sys_user: [
      { sys_id: EMPLOYEE, manager: MANAGER, active: true },
      { sys_id: OTHER_EMPLOYEE, manager: 'someone-else', active: true },
    ],
    lock: [
      { sys_id: 'ts-1', u_user: EMPLOYEE, u_year: 2026, u_month: 10, status },
    ],
    day: [
      { sys_id: 'd-1', u_user: EMPLOYEE, u_date: DATE, u_shift_type: 'day', u_comment: comment },
    ],
  };
}

function correct(overrides = {}, seed = seedFor()) {
  return runManagerServer({
    user: MANAGER,
    seed,
    input: {
      action: 'correctDay',
      userId: EMPLOYEE,
      date: DATE,
      shift: 'leave',
      reason: 'Entered on the wrong day',
      ...OCT,
      ...overrides,
    },
  });
}

describe('SP-29: audit row per correction', () => {
  test('AC-1/AC-2: a successful correction writes exactly one audit row with every field', () => {
    const { errors, tables } = correct();

    assert.deepEqual(errors, [], 'a valid correction must not raise an error');
    const audit = tables[TABLES.audit];
    assert.equal(audit.length, 1, 'exactly one audit row per correction');

    const row = audit[0];
    assert.equal(row.user, EMPLOYEE, 'user is the employee whose day changed');
    assert.equal(row.date, DATE);
    assert.equal(row.previous_shift, 'day');
    assert.equal(row.new_shift, 'leave');
    assert.equal(row.reason, 'Entered on the wrong day');
    assert.equal(row.changed_by, MANAGER, 'changed_by is the manager, not the employee');
    assert.ok(row.changed_on != null, 'changed_on is stamped');
  });

  test('AC-2: the reason is stored trimmed', () => {
    const { tables } = correct({ reason: '   Wrong shift keyed in   ' });
    assert.equal(tables[TABLES.audit][0].reason, 'Wrong shift keyed in');
  });

  test('AC-2: clearing a day records an empty new_shift, not a missing row', () => {
    const { errors, tables } = correct({ shift: '' });

    assert.deepEqual(errors, []);
    const row = tables[TABLES.audit][0];
    assert.equal(row.previous_shift, 'day');
    assert.equal(row.new_shift, '', 'a cleared day is recorded as an empty new shift');
    assert.equal(tables[TABLES.day].length, 0, 'the day itself is gone');
  });

  test('AC-3: the employee\'s own u_comment on the day is left untouched', () => {
    const { tables } = correct();

    const day = tables[TABLES.day].find((r) => r.u_date === DATE);
    assert.equal(day.u_shift_type, 'leave', 'the shift changed');
    assert.equal(day.u_comment, "Doctor's appointment", 'the employee\'s note is not rewritten');
  });
});

describe('SP-27: guards on the correction', () => {
  test('AC-4/AC-5: a correction without a reason is refused and audits nothing', () => {
    const { errors, tables } = correct({ reason: '   ' });

    assert.ok(errors.some((m) => m.includes('reason is required')), errors.join(' | '));
    assert.equal(tables[TABLES.audit].length, 0);
    assert.equal(tables[TABLES.day][0].u_shift_type, 'day', 'the day did not change');
  });

  test('AC-6: an approved month is refused and audits nothing', () => {
    const { errors, tables } = correct({}, seedFor({ status: 'approved' }));

    assert.ok(errors.some((m) => m.includes('already approved')), errors.join(' | '));
    assert.equal(tables[TABLES.audit].length, 0);
    assert.equal(tables[TABLES.day][0].u_shift_type, 'day');
  });

  test('AC-6: a rejected month is refused and audits nothing', () => {
    const { errors, tables } = correct({}, seedFor({ status: 'rejected' }));

    assert.ok(errors.some((m) => m.includes('back with the employee')), errors.join(' | '));
    assert.equal(tables[TABLES.audit].length, 0);
  });

  test('AC-7: a manager cannot correct a non-reportee and nothing is audited', () => {
    const { errors, tables } = correct({ userId: OTHER_EMPLOYEE }, seedFor());

    assert.ok(errors.some((m) => m.includes('direct reportees')), errors.join(' | '));
    assert.equal(tables[TABLES.audit].length, 0);
  });

  test('AC-8: a shift the employee could not have logged on that date is refused', () => {
    // 'oncall' is weekend/holiday only, and DATE is a Monday.
    const { errors, tables } = correct({ shift: 'oncall' });

    assert.ok(errors.some((m) => m.includes('not allowed')), errors.join(' | '));
    assert.equal(tables[TABLES.audit].length, 0, 'no audit row for a refused mint');
    assert.equal(tables[TABLES.day][0].u_shift_type, 'day');
  });

  test('AC-4: correcting a day to the value it already has is refused and audits nothing', () => {
    const { errors, tables } = correct({ shift: 'day' });

    assert.ok(errors.some((m) => m.includes('nothing to correct')), errors.join(' | '));
    assert.equal(tables[TABLES.audit].length, 0);
  });
});

describe('SP-29 / calendar: the employee sees the correction', () => {
  test('AC-9: loadDetail lists the correction with its reason and the manager', () => {
    const seed = seedFor();
    const first = correct({}, seed);
    assert.deepEqual(first.errors, []);

    const { data } = runManagerServer({
      user: MANAGER,
      seed: { ...seed, audit: first.tables[TABLES.audit] },
      input: { action: 'loadDetail', userId: EMPLOYEE, ...OCT },
    });

    assert.ok(data.detail, 'detail is populated for a reportee');
    assert.equal(data.detail.changes.length, 1);
    const change = data.detail.changes[0];
    assert.equal(change.date, DATE);
    assert.equal(change.reason, 'Entered on the wrong day');
    assert.equal(change.changedBy, MANAGER);
  });
});

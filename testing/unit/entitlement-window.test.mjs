import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loadScriptInclude } from './load-script-include.mjs';
import { fakeGlide } from './fake-glide.mjs';

/**
 * SP-34 — Seven weekday entitlement window, exercised offline against the real
 * ShiftPayEntitlements source.
 *
 *   node --test "testing/unit/*.test.mjs"
 *
 * Jira SP-34 (subtask of SP-32): "The window counts weekdays not calendar days;
 * the consuming shift is only selectable on a weekday inside an unconsumed
 * window." The comment on SP-34 records the reason: a window that expires over a
 * long weekend defeats the purpose of the entitlement.
 *
 *   AC-1  a grant opens a window of seven weekdays after the OC date
 *   AC-2  weekends are not counted, so a window spans a long weekend intact
 *   AC-3  the window is open strictly after the OC date, through its last day
 *   AC-4  a CO can only reserve an unconsumed window that covers its date
 *   AC-5  when several windows are open, the earliest is spent first
 *   AC-6  a consumed window is no longer open
 *
 * The expected dates below are written out by hand (and checked independently
 * in Python in analytics/SP-34-entitlement-window/), not recomputed by the code
 * under test.
 */

const TABLE = 'x_1995110_shift_0_shift_co_entitlement';
const CO = 'co';
const OC = 'oncall_co';
const USER = 'emp-1';

function entitlements(rows = []) {
  const tables = { [TABLE]: rows.map((r) => ({ ...r })) };
  const { ShiftPayEntitlements } = loadScriptInclude(['ShiftPayEntitlements'], {
    GlideRecord: fakeGlide(tables),
  });
  const ent = new ShiftPayEntitlements({
    userId: USER,
    entitlementTable: TABLE,
    coSysId: CO,
    compoundOcIds: { [OC]: true },
    enabled: true,
  });
  return { ent, tables };
}

/** Log a grants_co shift on `date` and return the window row it created. */
function grantOn(date) {
  const { ent, tables } = entitlements();
  ent.commitForNew(date, OC, null, `entry-${date}`, null);
  assert.equal(tables[TABLE].length, 1, 'one window row per grant');
  return tables[TABLE][0];
}

describe('SP-34 AC-1 / AC-2: the window is seven weekdays, not seven days', () => {
  test('a Friday grant runs through the Tuesday seven weekdays later', () => {
    // Fri 2 Oct: Mon 5, Tue 6, Wed 7, Thu 8, Fri 9, Mon 12, Tue 13.
    assert.equal(grantOn('2026-10-02').u_oc_window_end, '2026-10-13');
  });

  test('a Monday grant runs through the Wednesday seven weekdays later', () => {
    // Mon 5 Oct: Tue 6 ... Wed 14.
    assert.equal(grantOn('2026-10-05').u_oc_window_end, '2026-10-14');
  });

  test('a Thursday grant over a long weekend skips the weekend, not the window', () => {
    // Thu 8 Oct: Fri 9, Mon 12, Tue 13, Wed 14, Thu 15, Fri 16, Mon 19.
    // A calendar-day count would have ended on 2026-10-15.
    assert.equal(grantOn('2026-10-08').u_oc_window_end, '2026-10-19');
  });

  test('the count crosses a year end on weekdays, not on calendar dates', () => {
    // Wed 30 Dec 2026: Thu 31, Fri 1 Jan, Mon 4 ... Fri 8 Jan.
    assert.equal(grantOn('2026-12-30').u_oc_window_end, '2027-01-08');
  });

  test('the new window row is linked back to the OC entry that created it', () => {
    const row = grantOn('2026-10-02');
    assert.equal(row.u_user, USER);
    assert.equal(row.oc_date, '2026-10-02');
    assert.equal(row.u_oc_entry, 'entry-2026-10-02');
  });
});

describe('SP-34 AC-3: open strictly after the OC date, through the last day', () => {
  // Window: OC Fri 2 Oct, open through Tue 13 Oct.
  const window = [{
    sys_id: 'w1', u_user: USER, u_oc_entry: 'entry-1', oc_date: '2026-10-02',
    u_oc_window_end: '2026-10-13',
  }];

  test('the OC day itself is never covered by its own window', () => {
    const { ent } = entitlements(window);
    assert.equal(ent.hasUnconsumedFor(ent.loadUnconsumed(), '2026-10-02'), false);
  });

  test('a weekday inside the window is covered', () => {
    const { ent } = entitlements(window);
    assert.equal(ent.hasUnconsumedFor(ent.loadUnconsumed(), '2026-10-09'), true);
  });

  test('the last day of the window is still covered', () => {
    const { ent } = entitlements(window);
    assert.equal(ent.hasUnconsumedFor(ent.loadUnconsumed(), '2026-10-13'), true);
  });

  test('the day after the window is not covered', () => {
    const { ent } = entitlements(window);
    assert.equal(ent.hasUnconsumedFor(ent.loadUnconsumed(), '2026-10-14'), false);
  });

  test('a disabled entitlement never reports a window open', () => {
    const { ShiftPayEntitlements } = loadScriptInclude(['ShiftPayEntitlements'], {
      GlideRecord: fakeGlide({ [TABLE]: window.map((r) => ({ ...r })) }),
    });
    const off = new ShiftPayEntitlements({ userId: USER, entitlementTable: TABLE, enabled: false });
    assert.equal(off.hasUnconsumedFor([{ oc_date: '2026-10-02', window_end: '2026-10-13' }], '2026-10-09'), false);
  });
});

describe('SP-34 AC-4: a CO reserves only a window that covers its date', () => {
  const window = [{
    sys_id: 'w1', u_user: USER, u_oc_entry: 'entry-1', oc_date: '2026-10-02',
    u_oc_window_end: '2026-10-13',
  }];

  test('a CO on a weekday inside the window reserves that window', () => {
    const { ent } = entitlements(window);
    const reserved = ent.reserveForNew('2026-10-09', CO, null);
    assert.equal(reserved.ok, true);
    assert.equal(reserved.entitlementId, 'w1');
  });

  test('a CO outside every window is refused with the calendar wording', () => {
    const { ent } = entitlements(window);
    const reserved = ent.reserveForNew('2026-10-20', CO, null);
    assert.equal(reserved.ok, false);
    assert.match(reserved.error, /CO not available for 2026-10-20/);
  });

  test('a CO on the grant day itself is refused', () => {
    const { ent } = entitlements(window);
    assert.equal(ent.reserveForNew('2026-10-02', CO, null).ok, false);
  });
});

describe('SP-34 AC-5: the earliest open window is spent first', () => {
  test('two open windows: the one granted first is reserved', () => {
    const { ent } = entitlements([
      { sys_id: 'later', u_user: USER, u_oc_entry: 'e2', oc_date: '2026-10-05', u_oc_window_end: '2026-10-14' },
      { sys_id: 'earlier', u_user: USER, u_oc_entry: 'e1', oc_date: '2026-10-02', u_oc_window_end: '2026-10-13' },
    ]);
    assert.equal(ent.reserveForNew('2026-10-09', CO, null).entitlementId, 'earlier');
  });
});

describe('SP-34 AC-6: a consumed window is no longer open', () => {
  test('a window already consumed by a CO is excluded from the open set', () => {
    const { ent } = entitlements([
      {
        sys_id: 'spent', u_user: USER, u_oc_entry: 'e1', oc_date: '2026-10-02',
        u_oc_window_end: '2026-10-13', u_co_entry: 'co-entry', u_co_date: '2026-10-06',
      },
    ]);
    // length, not deepEqual: arrays built inside the vm context have another realm's prototype.
    assert.equal(ent.loadUnconsumed().length, 0);
    assert.equal(ent.hasUnconsumedFor(ent.loadUnconsumed(), '2026-10-09'), false);
  });

  test('consuming a window stamps the CO entry and date on it', () => {
    const { ent, tables } = entitlements([
      { sys_id: 'w1', u_user: USER, u_oc_entry: 'e1', oc_date: '2026-10-02', u_oc_window_end: '2026-10-13' },
    ]);
    ent.commitForNew('2026-10-09', CO, null, 'co-entry', 'w1');
    const row = tables[TABLE][0];
    assert.equal(row.u_co_entry, 'co-entry');
    assert.equal(row.u_co_date, '2026-10-09');
  });
});

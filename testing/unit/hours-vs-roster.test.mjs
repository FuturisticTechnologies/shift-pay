import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildHoursReport } from '../../tools/analyst/hours-vs-roster.mjs';

// Week of Mon 2026-01-05. Shift hours: UK = 8, half-day = 4.
const SHIFT_HOURS = [{ shift_type: 'UK', hours: '8' }, { shift_type: 'HALF', hours: '4' }];

const roster = (user, hours, week = '2026-01-05', manager = 'M1') =>
  ({ user_id: user, manager_id: manager, week_start: week, rostered_hours: hours });

const logged = (user, date, shift) => ({ user_id: user, date, shift_type: shift });

describe('buildHoursReport', () => {
  test('logged hours are summed from shift-hours and compared with the roster', () => {
    const r = buildHoursReport({
      roster: [roster('A', '40')],
      submissions: [
        logged('A', '2026-01-05', 'UK'), logged('A', '2026-01-06', 'UK'),
        logged('A', '2026-01-07', 'UK'), logged('A', '2026-01-08', 'UK'),
        logged('A', '2026-01-09', 'HALF'),
      ],
      shiftHours: SHIFT_HOURS,
      thresholdHours: '4',
    });
    const [row] = r.weekly;
    assert.equal(row.logged_hours, '36.00');
    assert.equal(row.rostered_hours, '40.00');
    assert.equal(row.difference, '-4.00');
    assert.equal(row.flag, ''); // exactly on the threshold is within it
  });

  test('a gap above the threshold is ABOVE or BELOW by direction', () => {
    const r = buildHoursReport({
      roster: [roster('A', '20'), roster('B', '40')],
      submissions: [logged('A', '2026-01-05', 'UK'), logged('A', '2026-01-06', 'UK'), logged('A', '2026-01-07', 'UK')],
      shiftHours: SHIFT_HOURS,
      thresholdHours: '4',
    });
    const byUser = Object.fromEntries(r.weekly.map((w) => [w.user_id, w.flag]));
    assert.equal(byUser.A, 'ABOVE'); // 24 logged vs 20 rostered
    assert.equal(byUser.B, 'BELOW'); // 0 logged vs 40 rostered
  });

  test('hours logged in a week with no roster row are flagged NO_ROSTER, not dropped', () => {
    const r = buildHoursReport({
      roster: [],
      submissions: [logged('A', '2026-01-05', 'UK')],
      shiftHours: SHIFT_HOURS,
      thresholdHours: '4',
    });
    assert.equal(r.weekly[0].flag, 'NO_ROSTER');
    assert.equal(r.weekly[0].logged_hours, '8.00');
    assert.equal(r.weekly[0].manager_id, 'UNASSIGNED');
  });
});

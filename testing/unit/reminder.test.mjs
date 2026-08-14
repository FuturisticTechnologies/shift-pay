import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reminderDate, isWorkingDay } from '../../tools/reminder/timing.mjs';

test('three working days before a Thursday export is the preceding Monday', () => {
  assert.equal(reminderDate('2026-10-15', 3), '2026-10-12');
});

test('weekends are not counted as working days', () => {
  assert.equal(isWorkingDay('2026-10-17'), false);
});

test('a holiday inside the window is not a working day, so the reminder moves back', () => {
  // 2026-10-19 is a Monday holiday. Three working days before Wednesday 2026-10-21 are 20, 16 and 15.
  assert.equal(reminderDate('2026-10-21', 3, ['2026-10-19']), '2026-10-15');
});

import { firstWorkingDay } from '../../tools/reminder/timing.mjs';
import { readFileSync } from 'node:fs';

const cfg = JSON.parse(readFileSync(new URL('../../deploy/reminder/holidays.json', import.meta.url), 'utf8'));

test('over twelve months the reminder is always the configured number of working days before export', () => {
  for (let i = 0; i < 12; i++) {
    const y = 2026 + Math.floor((9 - 1 + i) / 12), m = ((9 - 1 + i) % 12) + 1;
    const exp = firstWorkingDay(y, m, cfg.holidays);
    const rem = reminderDate(exp, cfg.reminderWorkingDaysBeforeExport, cfg.holidays);
    let n = 0, d = rem;
    while (d < exp) {
      const next = new Date(Date.parse(d + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
      d = next;
      if (d < exp && isWorkingDay(d) && cfg.holidays.indexOf(d) === -1) n++;
    }
    assert.equal(n, cfg.reminderWorkingDaysBeforeExport - 1, `export ${exp}`);
    assert.equal(isWorkingDay(rem) && cfg.holidays.indexOf(rem) === -1, true, `reminder ${rem}`);
  }
});

import { targetManagers } from '../../tools/reminder/targets.mjs';

test('the reminder reaches only managers with pending timesheets', () => {
  assert.deepEqual(targetManagers([{ id: 'm1', pendingTimesheets: 2 }, { id: 'm2', pendingTimesheets: 0 }]), ['m1']);
});

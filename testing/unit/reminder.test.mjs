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

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reminderDate, isWorkingDay } from '../../tools/reminder/timing.mjs';

test('three working days before a Thursday export is the preceding Monday', () => {
  assert.equal(reminderDate('2026-10-15', 3), '2026-10-12');
});

test('weekends are not counted as working days', () => {
  assert.equal(isWorkingDay('2026-10-17'), false);
});

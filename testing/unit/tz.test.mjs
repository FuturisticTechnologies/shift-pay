import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agree } from '../../tools/tz/agree.mjs';

test('a London month-end row agrees with London and its period', () => {
  const row = { instant: '2026-10-31T23:30:00Z', storedDate: '2026-10-31', exportedPeriod: '2026-10' };
  assert.deepEqual(agree(row, 'Europe/London'), []);
});

test('the same instant logged in Kolkata falls on the next day', () => {
  const row = { instant: '2026-10-31T23:30:00Z', storedDate: '2026-11-01', exportedPeriod: '2026-11' };
  assert.deepEqual(agree(row, 'Asia/Kolkata'), []);
});

test('a New York year-end row is judged on New York time, not UTC', () => {
  const row = { instant: '2027-01-01T04:00:00Z', storedDate: '2026-12-31', exportedPeriod: '2026-12' };
  assert.deepEqual(agree(row, 'America/New_York'), []);
});

import { readFileSync } from 'node:fs';
import { runCases } from '../../tools/tz/nightly.mjs';

test('every case in deploy/tz/cases.json agrees', () => {
  const cases = JSON.parse(readFileSync(new URL('../../deploy/tz/cases.json', import.meta.url), 'utf8'));
  assert.deepEqual(runCases(cases), []);
});

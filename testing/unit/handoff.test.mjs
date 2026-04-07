import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkLayout } from '../../tools/payroll/handoff.mjs';

const layout = JSON.parse(readFileSync(new URL('../../deploy/payroll-handoff/layout.json', import.meta.url), 'utf8'));
const good = 'employee_id,period,shift_type,amount_minor,currency\nE1,2026-10,Day,12000,INR\n';

test('a file in the agreed layout passes', () => {
  assert.deepEqual(checkLayout(good, layout), []);
});

test('a header that has changed is reported', () => {
  assert.deepEqual(checkLayout(good.replace('period', 'month'), layout), ['header_changed']);
});

test('a file written with a semicolon delimiter is reported as a delimiter change', () => {
  const semi = good.split(',').join(';');
  assert.ok(checkLayout(semi, layout).includes('delimiter_changed'));
});

import { checkTotals } from '../../tools/payroll/totals.mjs';

test('rows that sum to the run log total pass', () => {
  assert.deepEqual(checkTotals([{ amount_minor: 12000 }, { amount_minor: 3000 }], { total_minor: 15000 }), []);
});

test('a total that differs from the run log is reported', () => {
  assert.deepEqual(checkTotals([{ amount_minor: 12000 }], { total_minor: 15000 }), ['totals_mismatch']);
});

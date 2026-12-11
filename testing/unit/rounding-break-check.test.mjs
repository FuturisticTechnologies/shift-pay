import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { checkTimesheets, spanMinutes, paidMinutes, parseRule } from '../../tools/analyst/rounding-break-check.mjs';

const RULES = [
  { rule_id: 'R15N', rounding_mode: 'nearest', rounding_minutes: '15', break_after_minutes: '360', break_minutes: '30' },
  { rule_id: 'R06U', rounding_mode: 'up', rounding_minutes: '6', break_after_minutes: '', break_minutes: '' },
  { rule_id: 'R05D', rounding_mode: 'down', rounding_minutes: '5', break_after_minutes: '300', break_minutes: '15' },
  { rule_id: 'R00', rounding_mode: 'none', rounding_minutes: '', break_after_minutes: '', break_minutes: '' },
];

const sheet = (id, rule, start, end, hand = '') => ({ timesheet_id: id, date: '2026-09-07', rule_id: rule, start, end, hand_hours: hand });
const out = (id, hours) => ({ timesheet_id: id, exported_hours: hours });
const run = (timesheets, exported) => checkTimesheets({ rules: RULES, timesheets, exported }).rows;

describe('paid hours from a rule', () => {
  test('the break is deducted before the span is rounded', () => {
    // 08:50-17:10 is 500 minutes, minus 30 for the break, is 470, which rounds to 465 = 7.75 hours.
    const [row] = run([sheet('T1', 'R15N', '08:50', '17:10')], [out('T1', '7.75')]);
    assert.equal(row.calculated_hours, '7.75');
    assert.equal(row.status, 'OK');
  });

  test('up and down round in their own direction', () => {
    const up = parseRule(RULES[1]);
    const down = parseRule(RULES[2]);
    assert.equal(paidMinutes(62, up), 66);
    assert.equal(paidMinutes(62, down), 60);
  });

  test('a shift that ends before it starts runs past midnight', () => {
    assert.equal(spanMinutes('22:00', '06:00', 'T'), 480);
  });
});

describe('differences are traced to the rule that caused them', () => {
  test('hours exported without rounding are put down to rounding', () => {
    const [row] = run([sheet('T1', 'R15N', '08:50', '17:10')], [out('T1', '7.83')]);
    assert.equal(row.status, 'DIFFERENCE');
    assert.equal(row.difference, '0.08');
    assert.equal(row.cause, 'rounding not applied');
  });

  test('hours exported without the break are put down to the break', () => {
    // 500 minutes rounded to the nearest 15 is 495 = 8.25 hours.
    const [row] = run([sheet('T1', 'R15N', '08:50', '17:10')], [out('T1', '8.25')]);
    assert.equal(row.cause, 'unpaid break not deducted');
  });

  test('a difference no rule explains is said so', () => {
    const [row] = run([sheet('T1', 'R15N', '08:50', '17:10')], [out('T1', '9.00')]);
    assert.equal(row.cause, 'not explained by the configured rules');
  });
});

describe('rows that do not line up', () => {
  test('a timesheet with no export row is MISSING_EXPORT, not a zero', () => {
    const [row] = run([sheet('T1', 'R00', '09:00', '17:00')], []);
    assert.equal(row.status, 'MISSING_EXPORT');
    assert.equal(row.exported_hours, '');
  });

  test('an export row with no timesheet is reported', () => {
    const rows = run([], [out('X9', '2.00')]);
    assert.equal(rows[0].status, 'EXPORT_WITHOUT_TIMESHEET');
  });

  test('a hand value that the rule does not give is flagged even when the export agrees with it', () => {
    const [row] = run([sheet('T1', 'R15N', '09:00', '13:00', '4.25')], [out('T1', '4.25')]);
    assert.equal(row.status, 'HAND_CALC_DISAGREES');
    assert.match(row.cause, /4\.25/);
  });

  test('the export is checked against the hand value when there is one', () => {
    const [row] = run([sheet('T1', 'R00', '09:00', '17:00', '7.50')], [out('T1', '8.00')]);
    assert.equal(row.status, 'DIFFERENCE');
    assert.equal(row.difference, '0.50');
  });
});

describe('bad input stops the run', () => {
  test('a timesheet naming an unknown rule', () => {
    assert.throws(() => run([sheet('T1', 'NOPE', '09:00', '17:00')], []), /rule "NOPE"/);
  });

  test('a time that is not HH:MM', () => {
    assert.throws(() => run([sheet('T1', 'R00', '9am', '17:00')], []), /not a time/);
  });

  test('rounding with no increment', () => {
    assert.throws(() => parseRule({ rule_id: 'X', rounding_mode: 'up', rounding_minutes: '', break_after_minutes: '', break_minutes: '' }), /rounding_minutes is required/);
  });
});

describe('summary by rule', () => {
  test('counts the timesheets that are not OK and nets the differences', () => {
    const { summary } = checkTimesheets({
      rules: RULES,
      timesheets: [sheet('T1', 'R15N', '08:50', '17:10'), sheet('T2', 'R15N', '08:50', '17:10')],
      exported: [out('T1', '7.83'), out('T2', '7.75')],
    });
    assert.deepEqual(summary, [{ rule_id: 'R15N', timesheets: 2, not_ok: 1, net_difference_hours: '0.08' }]);
  });
});

describe('the break threshold', () => {
  test('a span exactly on the threshold has no break deducted', () => {
    const rule = parseRule(RULES[0]);
    assert.equal(paidMinutes(360, rule), 360);
    assert.equal(paidMinutes(361, rule), 330); // 361 - 30 = 331, nearest 15 is 330
  });
});

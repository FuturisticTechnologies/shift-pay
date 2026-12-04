import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loadScriptInclude } from './load-script-include.mjs';

/**
 * SP-134 — Month-on-month payroll variance, exercised offline against the real
 * ShiftPayVariance source.
 *
 *   node --test "testing/unit/*.test.mjs"
 *
 * Jira SP-134: "Compare each employee's current month total with their recent
 * average. Identify and highlight unusual increases or decreases. Ensure the
 * report is read-only. Apply the same two money rules followed in the other
 * payroll reports."
 *
 *   AC-1  each employee's current month is compared with a recent average
 *   AC-2  an increase or decrease at or beyond the threshold is flagged
 *   AC-3  the two money rules: month rows only, and money from the snapshot
 *   AC-4  currencies are never added, converted or defaulted (BR-X6, PC-2)
 *   AC-5  the baseline is the prior calendar months, and a missing month is not zero
 *   AC-6  too little history is reported as no-baseline, not as a variance
 *   AC-7  the report is read-only: the input rows are not changed
 *
 * Currency codes below are neutral placeholders, so a fixture never implies a
 * default currency.
 */

const A = 'AAA';
const B = 'BBB';

function variance(config) {
  const { ShiftPayVariance } = loadScriptInclude(['ShiftPayMoney', 'ShiftPayVariance']);
  return new ShiftPayVariance(config);
}

/** One month-total row, as read from the summary table (u_period_type = 'month'). */
function month(userId, year, m, currency, amount) {
  return { userId, periodType: 'month', year, month: m, currency, amount };
}

function week(userId, year, m, currency, amount) {
  return { userId, periodType: 'week', year, month: m, currency, amount };
}

/** Find the output row for one employee, currency and calendar month. */
function find(result, userId, currency, year, m) {
  return result.rows.find((r) =>
    r.userId === userId && r.currency === currency && r.year === year && r.month === m);
}

describe('SP-134 AC-1 / AC-2: compare with the recent average and flag the move', () => {
  // Baseline for September is the mean of June, July and August.
  const steady = [month('emp-1', 2026, 6, A, 100), month('emp-1', 2026, 7, A, 100), month('emp-1', 2026, 8, A, 100)];

  test('a small move is within the threshold', () => {
    const r = variance().compute([...steady, month('emp-1', 2026, 9, A, 105)]);
    const sep = find(r, 'emp-1', A, 2026, 9);
    assert.equal(sep.baseline, 100);
    assert.equal(sep.variance, 5);
    assert.equal(sep.variancePct, 0.05);
    assert.equal(sep.status, 'within');
  });

  test('an increase beyond the threshold is flagged as an increase', () => {
    const r = variance().compute([...steady, month('emp-1', 2026, 9, A, 130)]);
    const sep = find(r, 'emp-1', A, 2026, 9);
    assert.equal(sep.variance, 30);
    assert.equal(sep.variancePct, 0.3);
    assert.equal(sep.status, 'increase');
  });

  test('a decrease beyond the threshold is flagged as a decrease', () => {
    const r = variance().compute([...steady, month('emp-1', 2026, 9, A, 70)]);
    const sep = find(r, 'emp-1', A, 2026, 9);
    assert.equal(sep.variance, -30);
    assert.equal(sep.variancePct, -0.3);
    assert.equal(sep.status, 'decrease');
  });

  test('exactly at the threshold counts as a flag (>=, not >)', () => {
    const up = variance().compute([...steady, month('emp-1', 2026, 9, A, 125)]);
    assert.equal(find(up, 'emp-1', A, 2026, 9).status, 'increase');
    const down = variance().compute([...steady, month('emp-1', 2026, 9, A, 75)]);
    assert.equal(find(down, 'emp-1', A, 2026, 9).status, 'decrease');
  });

  test('the threshold is configurable', () => {
    const r = variance({ threshold: 0.5 }).compute([...steady, month('emp-1', 2026, 9, A, 130)]);
    assert.equal(find(r, 'emp-1', A, 2026, 9).status, 'within');
  });
});

describe('SP-134 AC-3: the two money rules', () => {
  test('week rows are skipped and counted, and never reach a total', () => {
    const r = variance().compute([
      month('emp-1', 2026, 6, A, 100),
      month('emp-1', 2026, 7, A, 100),
      month('emp-1', 2026, 8, A, 100),
      month('emp-1', 2026, 9, A, 105),
      week('emp-1', 2026, 9, A, 500),   // would swamp the month if it were summed
    ]);
    assert.equal(r.skippedNonMonth, 1);
    const sep = find(r, 'emp-1', A, 2026, 9);
    assert.equal(sep.current, 105);
    assert.equal(sep.status, 'within');
  });

  test('a row with no period type is not money and is skipped', () => {
    const r = variance().compute([{ userId: 'emp-1', year: 2026, month: 9, currency: A, amount: 999 }]);
    assert.equal(r.skippedNonMonth, 1);
    assert.equal(r.rows.length, 0);
  });

  test('amounts given as text are read as numbers, as the snapshot stores them', () => {
    const r = variance().compute([
      month('emp-1', 2026, 6, A, '100.00'),
      month('emp-1', 2026, 7, A, '100.00'),
      month('emp-1', 2026, 8, A, '100.00'),
      month('emp-1', 2026, 9, A, '130.00'),
    ]);
    assert.equal(find(r, 'emp-1', A, 2026, 9).status, 'increase');
  });
});

describe('SP-134 AC-4: currencies are never added, converted or defaulted', () => {
  test('a second currency is its own row and is not compared with the first', () => {
    const r = variance().compute([
      month('emp-1', 2026, 6, A, 100),
      month('emp-1', 2026, 7, A, 100),
      month('emp-1', 2026, 8, A, 100),
      month('emp-1', 2026, 9, A, 105),
      month('emp-1', 2026, 9, B, 999),   // no history in B: must not be compared with A
    ]);
    const bee = find(r, 'emp-1', B, 2026, 9);
    assert.equal(bee.current, 999);
    assert.equal(bee.baselineMonths, 0);
    assert.equal(bee.status, 'no-baseline');
    assert.equal(find(r, 'emp-1', A, 2026, 9).current, 105, 'A is not inflated by B');
  });

  test('an amount with no currency stays apart under the empty code, not assumed to be any currency', () => {
    const r = variance().compute([
      month('emp-2', 2026, 6, '', 100),
      month('emp-2', 2026, 7, '', 100),
      month('emp-2', 2026, 8, '', 100),
      month('emp-2', 2026, 9, '', 130),
      month('emp-2', 2026, 9, A, 40),
    ]);
    assert.equal(find(r, 'emp-2', '', 2026, 9).status, 'increase');
    assert.equal(find(r, 'emp-2', A, 2026, 9).status, 'no-baseline');
  });

  test('every output row names exactly one currency', () => {
    const r = variance().compute([
      month('emp-1', 2026, 9, A, 1),
      month('emp-1', 2026, 9, B, 2),
    ]);
    for (const row of r.rows) assert.equal(typeof row.currency, 'string');
    assert.equal(r.rows.length, 2);
  });
});

describe('SP-134 AC-5: the baseline is the prior calendar months', () => {
  test('a calendar month with no row is not counted as zero pay', () => {
    // March has no row (no timesheet). May is compared with Feb and Apr only.
    const r = variance().compute([
      month('emp-3', 2026, 2, A, 100),
      month('emp-3', 2026, 4, A, 100),
      month('emp-3', 2026, 5, A, 100),
    ]);
    const may = find(r, 'emp-3', A, 2026, 5);
    assert.equal(may.baselineMonths, 2);
    assert.equal(may.baseline, 100, 'not 66.67, which would treat March as zero');
    assert.equal(may.status, 'within');
  });

  test('a month with a row of zero (unpaid) is a month with a row and does lower the baseline', () => {
    const r = variance().compute([
      month('emp-4', 2026, 6, A, 100),
      month('emp-4', 2026, 7, A, 0),
      month('emp-4', 2026, 8, A, 100),
      month('emp-4', 2026, 9, A, 100),
    ]);
    const sep = find(r, 'emp-4', A, 2026, 9);
    assert.equal(sep.baselineMonths, 3);
    assert.equal(sep.baseline, 66.67);
    assert.equal(sep.status, 'increase');
  });

  test('the baseline window crosses a year end', () => {
    const r = variance().compute([
      month('emp-1', 2026, 10, A, 100),
      month('emp-1', 2026, 11, A, 100),
      month('emp-1', 2026, 12, A, 100),
      month('emp-1', 2027, 1, A, 150),
    ]);
    const jan = find(r, 'emp-1', A, 2027, 1);
    assert.equal(jan.baselineMonths, 3);
    assert.equal(jan.baseline, 100);
    assert.equal(jan.status, 'increase');
  });

  test('only the months immediately before are used, not older history', () => {
    // Jan-Mar 100 is outside the three-month window for July, which uses Apr-Jun.
    const r = variance().compute([
      month('emp-1', 2026, 1, A, 100),
      month('emp-1', 2026, 2, A, 100),
      month('emp-1', 2026, 3, A, 100),
      month('emp-1', 2026, 4, A, 200),
      month('emp-1', 2026, 5, A, 200),
      month('emp-1', 2026, 6, A, 200),
      month('emp-1', 2026, 7, A, 200),
    ]);
    const jul = find(r, 'emp-1', A, 2026, 7);
    assert.equal(jul.baseline, 200);
    assert.equal(jul.status, 'within');
  });
});

describe('SP-134 AC-6: too little history is no-baseline, not a variance', () => {
  test('the first month an employee has is no-baseline', () => {
    const r = variance().compute([month('emp-5', 2026, 9, A, 500)]);
    const sep = find(r, 'emp-5', A, 2026, 9);
    assert.equal(sep.status, 'no-baseline');
    assert.equal(sep.baseline, null);
    assert.equal(sep.variance, null);
    assert.equal(sep.variancePct, null);
  });

  test('fewer comparable months than minBaselineMonths is no-baseline', () => {
    const r = variance({ minBaselineMonths: 2 }).compute([
      month('emp-5', 2026, 6, A, 100),
      month('emp-5', 2026, 9, A, 500),
    ]);
    const sep = find(r, 'emp-5', A, 2026, 9);
    assert.equal(sep.baselineMonths, 1);
    assert.equal(sep.status, 'no-baseline');
  });

  test('a zero baseline has no percentage: zero to some pay is an increase', () => {
    const r = variance().compute([
      month('emp-6', 2026, 6, A, 0),
      month('emp-6', 2026, 7, A, 0),
      month('emp-6', 2026, 8, A, 0),
      month('emp-6', 2026, 9, A, 50),
    ]);
    const sep = find(r, 'emp-6', A, 2026, 9);
    assert.equal(sep.baseline, 0);
    assert.equal(sep.variancePct, null);
    assert.equal(sep.status, 'increase');
  });

  test('zero to zero is within', () => {
    const r = variance().compute([
      month('emp-6', 2026, 6, A, 0),
      month('emp-6', 2026, 7, A, 0),
      month('emp-6', 2026, 8, A, 0),
      month('emp-6', 2026, 9, A, 0),
    ]);
    assert.equal(find(r, 'emp-6', A, 2026, 9).status, 'within');
  });

  test('a month of zero after pay is a full decrease', () => {
    const r = variance().compute([
      month('emp-7', 2026, 6, A, 100),
      month('emp-7', 2026, 7, A, 100),
      month('emp-7', 2026, 8, A, 100),
      month('emp-7', 2026, 9, A, 0),
    ]);
    const sep = find(r, 'emp-7', A, 2026, 9);
    assert.equal(sep.variancePct, -1);
    assert.equal(sep.status, 'decrease');
  });
});

describe('SP-134 AC-7: the report is read-only', () => {
  test('compute does not change the rows it was given', () => {
    const input = [
      month('emp-1', 2026, 6, A, 100),
      month('emp-1', 2026, 7, A, 100),
      month('emp-1', 2026, 8, A, 100),
      month('emp-1', 2026, 9, A, 130),
      week('emp-1', 2026, 9, A, 500),
    ];
    const before = JSON.stringify(input);
    variance().compute(input);
    assert.equal(JSON.stringify(input), before);
  });

  test('the same input gives the same output on every run', () => {
    const input = [
      month('emp-2', 2026, 6, A, 100),
      month('emp-1', 2026, 6, A, 100),
      month('emp-1', 2026, 7, A, 100),
      month('emp-1', 2026, 8, A, 100),
      month('emp-1', 2026, 9, A, 130),
    ];
    const first = JSON.stringify(variance().compute(input));
    const second = JSON.stringify(variance().compute(input));
    assert.equal(first, second);
  });

  test('output is ordered by employee, then currency, then month', () => {
    const r = variance().compute([
      month('emp-2', 2026, 6, A, 1),
      month('emp-1', 2026, 7, B, 1),
      month('emp-1', 2026, 6, A, 1),
    ]);
    // Array.from, not .map: a .map on a vm-realm array returns another vm-realm array.
    assert.deepEqual(
      Array.from(r.rows, (x) => [x.userId, x.currency, x.year, x.month]),
      [['emp-1', A, 2026, 6], ['emp-1', B, 2026, 7], ['emp-2', A, 2026, 6]]
    );
  });
});

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildQueryReport, medianHundredths } from '../../tools/analyst/pay-queries.mjs';

let n = 0;
const q = (cause, opened, resolved, fix = 'data') => ({ ticket_id: `T${++n}`, opened_on: opened, resolved_on: resolved, cause, fix_type: fix });
const report = (queries, top) => buildQueryReport({ queries, top });

describe('by cause', () => {
  test('gives volume, share and resolution time, with the commonest cause first', () => {
    const { causeRows } = report([
      q('wrong rate', '2026-08-03', '2026-08-05'), q('wrong rate', '2026-08-04', '2026-08-10'), q('wrong rate', '2026-08-04', '2026-08-04'),
      q('late back pay', '2026-08-05', '2026-08-15', 'process'),
    ]);
    assert.deepEqual(causeRows[0], {
      cause: 'wrong rate', tickets: 3, share_pct: '75.00', resolved: 3, open: 0, average_days: '2.67', median_days: '2.00', longest_days: '6',
    });
    assert.deepEqual(causeRows.map((c) => c.cause), ['wrong rate', 'late back pay', 'ALL']);
    assert.equal(causeRows[2].tickets, 4);
  });

  test('an open ticket is counted but has no resolution time and is not averaged as zero', () => {
    const { causeRows } = report([q('wrong rate', '2026-08-03', '2026-08-09'), q('wrong rate', '2026-08-04', '')]);
    assert.deepEqual([causeRows[0].tickets, causeRows[0].resolved, causeRows[0].open, causeRows[0].average_days], [2, 1, 1, '6.00']);
  });

  test('a cause with nothing resolved has blank times', () => {
    const { causeRows } = report([q('wrong rate', '2026-08-03', '')]);
    assert.deepEqual([causeRows[0].average_days, causeRows[0].median_days, causeRows[0].longest_days], ['', '', '']);
  });

  test('the median of an even number of tickets is the mean of the middle two', () => {
    assert.equal(medianHundredths([1, 2, 4, 9]), 300);
    assert.equal(medianHundredths([1, 2, 4]), 200);
  });
});

describe('removable causes', () => {
  test('are ranked by removable tickets, then by the days they took', () => {
    const { fixable } = report([
      q('a', '2026-08-03', '2026-08-04', 'data'), q('a', '2026-08-03', '2026-08-04', 'process'),
      q('b', '2026-08-03', '2026-08-13', 'process'), q('b', '2026-08-03', '2026-08-13', 'data'),
      q('c', '2026-08-03', '2026-08-04', 'data'),
    ]);
    assert.deepEqual(fixable.map((f) => [f.rank, f.cause, f.removable_tickets, f.resolution_days]), [[1, 'b', 2, 20], [2, 'a', 2, 2], [3, 'c', 1, 1]]);
  });

  test('only the top few are listed, three by default', () => {
    const queries = ['a', 'b', 'c', 'd'].map((c) => q(c, '2026-08-03', '2026-08-04'));
    assert.equal(report(queries).fixable.length, 3);
    assert.equal(report(queries, 2).fixable.length, 2);
  });

  test('a cause with no removable ticket is not listed', () => {
    assert.deepEqual(report([q('one-off', '2026-08-03', '2026-08-04', 'none')]).fixable, []);
  });

  test('the fix types of a cause are shown with their counts', () => {
    const { fixable } = report([q('a', '2026-08-03', '2026-08-04', 'data'), q('a', '2026-08-03', '2026-08-04', 'process'), q('a', '2026-08-03', '2026-08-04', 'data')]);
    assert.equal(fixable[0].fix_types, 'data:2 process:1');
  });
});

describe('inputs that stop the run', () => {
  test('a fix type the tool does not know', () => {
    assert.throws(() => report([q('a', '2026-08-03', '2026-08-04', 'retrain')]), /fix_type "retrain"/);
  });

  test('a blank cause', () => {
    assert.throws(() => report([q('', '2026-08-03', '2026-08-04')]), /cause is blank/);
  });

  test('a ticket resolved before it was opened', () => {
    assert.throws(() => report([q('a', '2026-08-05', '2026-08-04')]), /resolved_on is before opened_on/);
  });

  test('a date that is not a date', () => {
    assert.throws(() => report([q('a', '3 Aug', '2026-08-04')]), /opened_on "3 Aug"/);
  });

  test('a day that does not exist in the month', () => {
    assert.throws(() => report([q('a', '2026-09-31', '2026-10-02')]), /opened_on "2026-09-31"/);
  });

  test('top must be a whole number of at least 1', () => {
    assert.throws(() => report([], 0), /top must be/);
    assert.throws(() => report([], '2.5'), /top must be/);
  });

  test('no tickets gives no rows rather than an error', () => {
    assert.deepEqual(report([]), { causeRows: [], fixable: [] });
  });
});

describe('what counts as removable', () => {
  test('explaining it to the worker does not remove the cause', () => {
    const { fixable } = report([q('payslip', '2026-08-03', '2026-08-04', 'worker'), q('payslip', '2026-08-03', '2026-08-04', 'worker')]);
    assert.deepEqual(fixable, []);
  });

  test('a cause with a mix counts only its data and process tickets', () => {
    const { fixable } = report([q('a', '2026-08-03', '2026-08-04', 'worker'), q('a', '2026-08-03', '2026-08-04', 'data'), q('a', '2026-08-03', '2026-08-04', 'none')]);
    assert.deepEqual([fixable[0].removable_tickets, fixable[0].removable_share_pct, fixable[0].fix_types], [1, '33.33', 'data:1 worker:1 none:1']);
  });
});

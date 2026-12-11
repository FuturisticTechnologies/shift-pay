import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicates } from '../../tools/analyst/duplicate-entries.mjs';

let n = 0;
const rec = (over = {}) => ({
  record_id: `R${String(++n).padStart(3, '0')}`, record_type: 'shift', worker_id: 'W1', site: 'LDN',
  start: '2026-09-07 09:00', hours: '8.00', pay: '96.00', source: 'portal', created_on: '2026-09-07 17:00', ...over,
});
const find = (records) => findDuplicates({ records });

describe('duplicate groups', () => {
  test('two records for the same worker, site and start are one original and one duplicate', () => {
    const a = rec();
    const b = rec({ source: 'import', created_on: '2026-09-08 02:00' });
    const { rows, totals } = find([b, a]);
    assert.deepEqual(rows.map((r) => [r.record_id, r.role]), [[a.record_id, 'ORIGINAL'], [b.record_id, 'DUPLICATE']]);
    assert.deepEqual(totals, { groups: 1, duplicate_records: 1, hours: '8.00', pay: '96.00' });
  });

  test('only the duplicates count towards hours and pay, not the original', () => {
    const { totals } = find([rec(), rec({ created_on: '2026-09-07 17:01' }), rec({ created_on: '2026-09-07 17:02' })]);
    assert.equal(totals.duplicate_records, 2);
    assert.equal(totals.hours, '16.00');
    assert.equal(totals.pay, '192.00');
  });

  test('a different site, worker or start is not a duplicate', () => {
    const { rows } = find([rec(), rec({ site: 'MAN' }), rec({ worker_id: 'W2' }), rec({ start: '2026-09-07 10:00' })]);
    assert.equal(rows.length, 0);
  });

  test('a tie on created_on goes to the lowest record_id', () => {
    const { rows } = find([rec({ record_id: 'R9' }), rec({ record_id: 'R2' })]);
    assert.equal(rows[0].record_id, 'R2');
    assert.equal(rows[0].role, 'ORIGINAL');
  });
});

describe('which source made the duplicate', () => {
  test('the gap in minutes from the original is reported', () => {
    const { rows } = find([rec(), rec({ source: 'import', created_on: '2026-09-08 02:00' })]);
    assert.equal(rows[1].gap_minutes, '540');
  });

  test('duplicates are counted by original source and duplicate source', () => {
    const { sources } = find([
      rec(), rec({ source: 'import', created_on: '2026-09-08 02:00' }),
      rec({ worker_id: 'W2' }), rec({ worker_id: 'W2', source: 'import', created_on: '2026-09-08 02:00' }),
      rec({ worker_id: 'W3' }), rec({ worker_id: 'W3', created_on: '2026-09-07 17:00' }),
    ]);
    assert.deepEqual(sources.map((s) => [s.original_source, s.duplicate_source, s.duplicates]), [
      ['portal', 'import', 2], ['portal', 'portal', 1],
    ]);
  });

  test('a blank source is reported as unknown', () => {
    const { sources } = find([rec(), rec({ source: '', created_on: '2026-09-07 17:05' })]);
    assert.equal(sources[0].duplicate_source, 'unknown');
  });
});

describe('pay that differs inside a group', () => {
  test('is flagged on every row of the group', () => {
    const { rows } = find([rec(), rec({ pay: '104.00', created_on: '2026-09-07 17:05' })]);
    assert.deepEqual(rows.map((r) => r.pay_differs), ['Y', 'Y']);
  });

  test('is not flagged when every record carries the same pay', () => {
    const { rows } = find([rec(), rec({ created_on: '2026-09-07 17:05' })]);
    assert.deepEqual(rows.map((r) => r.pay_differs), ['', '']);
  });
});

describe('bad input', () => {
  test('a record type that is neither shift nor timesheet', () => {
    assert.throws(() => find([rec({ record_type: 'roster' })]), /record_type "roster"/);
  });

  test('a start that is not a date and time', () => {
    assert.throws(() => find([rec({ start: '07/09/2026 09:00' })]), /start "07\/09\/2026 09:00"/);
  });

  test('pay with more than two places', () => {
    assert.throws(() => find([rec({ pay: '96.001' })]), /at most 2 places/);
  });
});

describe('shifts and timesheets', () => {
  test('a shift and a timesheet entry for the same start are not duplicates of each other', () => {
    const { rows } = find([rec(), rec({ record_type: 'timesheet', created_on: '2026-09-08 06:00' })]);
    assert.equal(rows.length, 0);
  });

  test('two timesheet entries for the same start are', () => {
    const { totals } = find([
      rec({ record_type: 'timesheet' }), rec({ record_type: 'timesheet', created_on: '2026-09-07 17:01' }),
    ]);
    assert.equal(totals.duplicate_records, 1);
  });
});

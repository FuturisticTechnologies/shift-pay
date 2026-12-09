import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRows, validateRows } from '../../tools/holidays/validate.mjs';

test('a clean file has no errors', () => {
  const rows = parseRows('date,name\n2027-01-01,New Year\n2027-03-26,Good Friday\n');
  assert.deepEqual(validateRows(rows), []);
});

test('a malformed date, an empty name and a duplicate date are each reported with their line', () => {
  const rows = parseRows('date,name\n01/01/2027,New Year\n2027-03-26,\n2027-03-26,Good Friday\n');
  assert.deepEqual(validateRows(rows).map(e => [e.line, e.reason.split(' ')[0]]), [[2, 'date'], [3, 'name'], [4, 'duplicate']]);
});

test('30 February is rejected even though it matches the date pattern', () => {
  const errors = validateRows(parseRows('date,name\n2027-02-30,Nothing\n'));
  assert.equal(errors.length, 1);
  assert.match(errors[0].reason, /real date/);
});

test('a row from another year is reported when the year is given', () => {
  const rows = parseRows('date,name\n2028-01-01,New Year\n');
  assert.deepEqual(validateRows(rows).map(e => e.line), []);
  assert.equal(validateRows(rows, 2027).length, 1);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toImportPayload } from '../../tools/holidays/import.mjs';
import { parseRows } from '../../tools/holidays/validate.mjs';

test('rows become import set payloads with the fields named in the transform map', () => {
  const map = { field_map: { date: 'holiday_date', name: 'holiday_name' } };
  const payload = toImportPayload(parseRows('date,name\n2027-03-26,Good Friday\n'), map);
  assert.deepEqual(payload, [{ holiday_date: '2027-03-26', holiday_name: 'Good Friday' }]);
});

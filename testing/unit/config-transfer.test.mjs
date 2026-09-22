import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBundle } from '../../tools/config-transfer/bundle.mjs';

const config = { config: ['u_shift_type_catalog'], transactional: ['u_shift_submission'] };

test('a bundle keeps configuration and refuses transactional data', () => {
  const b = buildBundle({ u_shift_type_catalog: [{ sys_id: 'a' }] }, { 'x_1995110_shift_0.export_split_by': 'none' }, config);
  assert.deepEqual(Object.keys(b.tables), ['u_shift_type_catalog']);
  assert.throws(() => buildBundle({ u_shift_submission: [] }, {}, config), /transactional/);
  assert.throws(() => buildBundle({ sys_user: [] }, {}, config), /not a configuration table/);
});

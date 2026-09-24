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

import { validateBundle } from '../../tools/config-transfer/validate.mjs';

test('validation flags a transactional table and a secret-looking property', () => {
  const errors = validateBundle({ schema: 1, tables: { u_shift_submission: [] }, properties: { 'x.api_password': 'x' } }, config);
  assert.equal(errors.length, 2);
  assert.deepEqual(validateBundle({ schema: 1, tables: {}, properties: { 'x.export_split_by': 'none' } }, config), []);
});

import { previewDiff } from '../../tools/config-transfer/diff.mjs';

test('the preview counts added, changed and removed rows and lists changed properties', () => {
  const current = { tables: { t: [{ sys_id: '1', v: 1 }, { sys_id: '2', v: 1 }] }, properties: { p: 'a' } };
  const incoming = { tables: { t: [{ sys_id: '1', v: 2 }, { sys_id: '3', v: 1 }] }, properties: { p: 'b' } };
  const d = previewDiff(current, incoming);
  assert.deepEqual(d.tables.t, { added: 1, removed: 1, changed: 1 });
  assert.deepEqual(d.properties.p, { from: 'a', to: 'b' });
});

import { parseArgs } from '../../tools/config-transfer/cli.mjs';

test('import previews unless --apply is given', () => {
  assert.equal(parseArgs(['import', 'b.json']).apply, false);
  assert.equal(parseArgs(['import', 'b.json', '--apply']).apply, true);
  assert.throws(() => parseArgs(['delete', 'b.json']), /usage/);
});

test('a bundle from another schema version is refused', () => {
  const errors = validateBundle({ schema: 2, tables: {}, properties: {} }, config);
  assert.match(errors[0], /schema 2 is not 1/);
});

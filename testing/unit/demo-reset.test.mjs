import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';
import { assertDemoInstance, clearTable, applyBaseline, loadBaseline, DATA_TABLES } from '../../tools/demo/reset-demo.mjs';

/**
 * SP-227: the nightly reset may only ever touch the demo instance. It clears the
 * transactional tables and nothing else, and it writes the baseline properties back.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const DEMO = 'demo-shiftpay.service-now.com';

test('the reset refuses a host other than the one named, even if marked as demo', () => {
  assert.throws(
    () => assertDemoInstance({ flagValue: 'true', host: 'prod.service-now.com', expectedHost: DEMO }),
    /is not the demo host/
  );
});

test('the reset refuses an instance that is not marked as demo', () => {
  assert.throws(
    () => assertDemoInstance({ flagValue: 'false', host: DEMO, expectedHost: DEMO }),
    /is not true/
  );
  assert.throws(() => assertDemoInstance({ flagValue: undefined, host: DEMO, expectedHost: DEMO }), /is not true/);
});

test('the reset refuses to run when no expected host is given', () => {
  assert.throws(() => assertDemoInstance({ flagValue: 'true', host: DEMO, expectedHost: '' }), /SHIFTPAY_DEMO_HOST is not set/);
});

test('the reset runs only when the host matches and the instance is marked demo', () => {
  assert.doesNotThrow(() => assertDemoInstance({ flagValue: 'true', host: DEMO, expectedHost: DEMO }));
});

test('only transactional tables are cleared: never the catalogue, users or configuration', () => {
  assert.ok(DATA_TABLES.length > 0);
  for (const table of ['x_1995110_shift_0_shift_type', 'sys_user', 'sys_properties']) {
    assert.ok(!DATA_TABLES.includes(table), `${table} must not be cleared`);
  }
});

test('clearTable pages through every row until the table is empty', async () => {
  const pages = [[{ sys_id: 'a' }, { sys_id: 'b' }], [{ sys_id: 'c' }], []];
  const calls = [];
  const call = async (method, path) => {
    calls.push(`${method} ${path}`);
    if (method === 'GET') return { result: pages.shift() };
    return {};
  };
  assert.equal(await clearTable(call, 'x_t'), 3);
  assert.equal(calls.filter(c => c.startsWith('DELETE')).length, 3);
});

test('applyBaseline writes each baseline property back by name', async () => {
  const writes = [];
  const call = async (method, path, body) => {
    if (method === 'GET') return { result: [{ sys_id: `id-${path.length}` }] };
    writes.push({ path, body });
    return {};
  };
  await applyBaseline(call, { 'x_1995110_shift_0.export_split_by': 'none' });
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].body, { value: 'none' });
});

test('the shipped baseline is valid and turns the demo flag on', () => {
  const props = loadBaseline(join(ROOT, 'demo', 'baseline', 'properties.json'));
  assert.equal(props['x_1995110_shift_0.demo_instance'], 'true');
});

test('the demo users cover every ShiftPay role', () => {
  const users = JSON.parse(readFileSync(join(ROOT, 'demo', 'baseline', 'users.json'), 'utf8')).users;
  const roles = new Set(users.flatMap(u => u.roles));
  assert.ok(roles.has('x_1995110_shift_0.admin'));
  assert.ok(roles.has('x_1995110_shift_0.user'));
  for (const u of users) assert.ok(u.email.endsWith('@example.invalid'), `${u.user_name} must use a reserved domain`);
});

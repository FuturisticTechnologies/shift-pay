#!/usr/bin/env node
/**
 * Nightly reset of the ShiftPay demo instance (SP-227). Clears the transactional
 * tables back to an empty baseline and writes the demo properties again. It
 * refuses to run unless the instance is marked as a demo and its host is the one
 * the operator named.
 *
 *   node tools/demo/reset-demo.mjs
 *
 * Environment:
 *   SHIFTPAY_BASE_URL    demo instance URL (required)
 *   SHIFTPAY_DEMO_HOST   the host the demo instance must have (required)
 *   SHIFTPAY_USER, SHIFTPAY_PASSWORD   reset account (required)
 *
 * Never cleared: the shift type catalogue, user records, and any property not in the baseline.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname, join } from 'node:path';

export const DEMO_FLAG = 'x_1995110_shift_0.demo_instance';

// Transactional tables only. The catalogue and users are not here, on purpose.
export const DATA_TABLES = [
  'x_1995110_shift_0_u_shift_submission',
  'x_1995110_shift_0_monthly_timesheet',
  'x_1995110_shift_0_shift_submission_summary',
  'x_1995110_shift_0_shift_co_entitlement',
  'x_1995110_shift_0_shift_day_change',
];

// Refuses anything that is not the demo instance the operator named.
export function assertDemoInstance({ flagValue, host, expectedHost }) {
  if (!expectedHost) throw new Error('SHIFTPAY_DEMO_HOST is not set; refusing to reset without it.');
  if (host !== expectedHost) throw new Error(`instance host ${host} is not the demo host ${expectedHost}; refusing to reset.`);
  if (String(flagValue).trim().toLowerCase() !== 'true') {
    throw new Error(`${DEMO_FLAG} is not true on this instance; refusing to reset.`);
  }
}

export function loadBaseline(file) {
  const cfg = JSON.parse(readFileSync(file, 'utf8'));
  for (const [name, value] of Object.entries(cfg.properties)) {
    if (!name.startsWith('x_1995110_shift_0.')) throw new Error(`baseline property ${name} is outside the app scope`);
    if (typeof value !== 'string') throw new Error(`baseline property ${name} must be a string`);
  }
  return cfg.properties;
}

function auth(user, password) {
  return 'Basic ' + Buffer.from(`${user}:${password}`).toString('base64');
}

// One Table API call. DELETE returns 204 with no body.
export function makeCall(base, user, password, fetchImpl = fetch) {
  const headers = { Authorization: auth(user, password), Accept: 'application/json' };
  return async (method, path, body) => {
    const res = await fetchImpl(new URL(path, base), {
      method,
      headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`${method} ${path} failed: HTTP ${res.status}`);
    return res.status === 204 ? {} : res.json();
  };
}

// Deletes every row of one table, one page at a time, until a page comes back empty.
// Returns the number deleted.
export async function clearTable(call, table) {
  let deleted = 0;
  for (;;) {
    const rows = (await call('GET', `/api/now/table/${table}?sysparm_fields=sys_id&sysparm_limit=200`)).result || [];
    if (rows.length === 0) return deleted;
    for (const row of rows) await call('DELETE', `/api/now/table/${table}/${row.sys_id}`);
    deleted += rows.length;
  }
}

export async function applyBaseline(call, properties) {
  for (const [name, value] of Object.entries(properties)) {
    const query = encodeURIComponent(`name=${name}`);
    const rows = (await call('GET', `/api/now/table/sys_properties?sysparm_query=${query}&sysparm_fields=sys_id`)).result || [];
    if (rows.length !== 1) throw new Error(`expected one system property ${name}, found ${rows.length}`);
    await call('PATCH', `/api/now/table/sys_properties/${rows[0].sys_id}`, { value });
  }
}

const BASELINE_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'demo', 'baseline', 'properties.json');

async function main() {
  const base = process.env.SHIFTPAY_BASE_URL;
  const user = process.env.SHIFTPAY_USER;
  const password = process.env.SHIFTPAY_PASSWORD;
  if (!base || !user || !password) throw new Error('SHIFTPAY_BASE_URL, SHIFTPAY_USER and SHIFTPAY_PASSWORD are required.');
  const call = makeCall(base, user, password);

  const flag = await call('GET', `/api/now/table/sys_properties?sysparm_query=${encodeURIComponent(`name=${DEMO_FLAG}`)}&sysparm_fields=value`);
  assertDemoInstance({
    flagValue: flag.result?.[0]?.value,
    host: new URL(base).host,
    expectedHost: process.env.SHIFTPAY_DEMO_HOST,
  });

  for (const table of DATA_TABLES) {
    const n = await clearTable(call, table);
    console.log(`cleared ${n} row(s) from ${table}`);
  }
  await applyBaseline(call, loadBaseline(BASELINE_FILE));
  console.log('demo reset complete');
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error(err.message);
    process.exitCode = 1;
  });
}

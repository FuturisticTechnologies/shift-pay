#!/usr/bin/env node
/**
 * Set the Comp-Off module switch on an instance, for the ATF on/off matrix in
 * .github/workflows/atf-nightly.yml. Writes one system property through the
 * Table API and nothing else.
 *
 *   node tools/co-toggle/set-co-toggle.mjs on|off
 *
 * Environment:
 *   SHIFTPAY_BASE_URL   instance base URL (required)
 *   SHIFTPAY_USER       account allowed to write sys_properties (required)
 *   SHIFTPAY_PASSWORD   its password (required)
 *
 * The property must already exist in the application scope. This script never creates it.
 */
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const CO_PROPERTY = 'x_1995110_shift_0.co_module_enabled';

export function stateToValue(state) {
  if (state === 'on') return 'true';
  if (state === 'off') return 'false';
  throw new Error(`expected "on" or "off", got "${state}"`);
}

export function propertyQueryUrl(baseUrl, query) {
  const path = `/api/now/table/sys_properties?sysparm_query=${encodeURIComponent(query)}&sysparm_fields=sys_id,name,value`;
  return new URL(path, baseUrl).toString();
}

function basicAuth(user, password) {
  return 'Basic ' + Buffer.from(`${user}:${password}`).toString('base64');
}

async function main() {
  const base = process.env.SHIFTPAY_BASE_URL;
  const user = process.env.SHIFTPAY_USER;
  const password = process.env.SHIFTPAY_PASSWORD;
  if (!base || !user || !password) {
    throw new Error('SHIFTPAY_BASE_URL, SHIFTPAY_USER and SHIFTPAY_PASSWORD are required.');
  }
  const value = stateToValue(process.argv[2]);
  const headers = { Authorization: basicAuth(user, password), Accept: 'application/json' };

  const lookup = await fetch(propertyQueryUrl(base, `name=${CO_PROPERTY}`), { headers });
  if (!lookup.ok) throw new Error(`lookup failed: HTTP ${lookup.status}`);
  const rows = (await lookup.json()).result || [];
  if (rows.length !== 1) {
    throw new Error(`expected one ${CO_PROPERTY} property, found ${rows.length}. Create it in the application scope first.`);
  }

  const update = await fetch(new URL(`/api/now/table/sys_properties/${rows[0].sys_id}`, base), {
    method: 'PATCH',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ value }),
  });
  if (!update.ok) throw new Error(`update failed: HTTP ${update.status}`);
  console.log(`${CO_PROPERTY} set to ${value}`);
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error(err.message);
    process.exitCode = 1;
  });
}

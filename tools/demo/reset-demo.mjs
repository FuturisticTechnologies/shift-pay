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

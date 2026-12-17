import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * System properties this application reads must sit under its own scope
 * prefix. SP-144.
 *
 * x_shiftpay.* is not this application's scope, so a scanner flags it and no
 * such property exists on the instance. This test fails if a shipped widget or
 * Script Include reads a property under that prefix again.
 *
 * Docs, tests, tools and analytics samples are excluded: they describe the old name on purpose.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCOPE_PREFIX = 'x_1995110_shift_0.';
const FORBIDDEN = /x_shiftpay\./;

function listSource(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['testing', 'tools', 'analytics', 'One Time Scripts'].includes(entry.name)) continue;
      listSource(full, out);
    } else if (/\.(js|mjs|html|json|scss)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('scoped system property names', () => {
  test('no shipped source reads a property under the old x_shiftpay prefix', () => {
    const offenders = listSource(ROOT).filter((f) => FORBIDDEN.test(fs.readFileSync(f, 'utf8')));
    assert.deepEqual(offenders.map((f) => path.relative(ROOT, f)), []);
  });

  test('the holiday property default uses the application scope prefix', () => {
    const src = fs.readFileSync(path.join(ROOT, 'Script Includes', 'ShiftPayCalendarRules.js'), 'utf8');
    const m = src.match(/holidayProperty\s*=\s*config\.holidayProperty\s*\|\|\s*'([^']+)'/);
    assert.ok(m, 'holidayProperty default not found');
    assert.ok(m[1].startsWith(SCOPE_PREFIX), `expected ${SCOPE_PREFIX}…, got ${m[1]}`);
  });
});

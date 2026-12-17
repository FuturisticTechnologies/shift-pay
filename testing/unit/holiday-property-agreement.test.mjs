import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The calendar widget and ShiftPayCalendarRules must read the same holiday
 * system property. SP-144.
 *
 * The widget keeps its own HOLIDAY_PROP constant for the holiday-config
 * display, and the Script Include keeps the default it actually reads. If the
 * two drift, the banner reports one property while the rules read another.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, ...rel), 'utf8');
}

describe('holiday property agreement', () => {
  test('widget HOLIDAY_PROP equals the Script Include default', () => {
    const widget = read(['Employee Calendar UI Widget', 'widget.server-script.js']);
    const rules = read(['Script Includes', 'ShiftPayCalendarRules.js']);

    const w = widget.match(/var\s+HOLIDAY_PROP\s*=\s*'([^']+)'/);
    const r = rules.match(/holidayProperty\s*=\s*config\.holidayProperty\s*\|\|\s*'([^']+)'/);
    assert.ok(w, 'HOLIDAY_PROP not found in the calendar server script');
    assert.ok(r, 'holidayProperty default not found in ShiftPayCalendarRules');
    assert.equal(w[1], r[1]);
  });
});

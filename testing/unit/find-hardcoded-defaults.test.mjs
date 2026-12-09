import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { findHardcoded, layerOf } from '../../tools/analyst/find-hardcoded-defaults.mjs';

describe('findHardcoded', () => {
  test('finds an INR fallback, a currency symbol and an en-IN locale, with line numbers', () => {
    const hits = findHardcoded([{
      path: 'Employee Calendar UI Widget/widget.clientscript.js',
      text: "var a = 1;\n  currency: row.currency || 'INR',\n  var s = '₹';\n  n.toLocaleString('en-IN');",
    }]);
    assert.deepEqual(hits.map((h) => [h.line, h.kind, h.layer]), [
      [2, 'currency_code_default', 'widget'],
      [3, 'currency_symbol', 'widget'],
      [4, 'locale', 'widget'],
    ]);
  });

  test('skips tests, the tool itself, documentation and non-code files', () => {
    const hits = findHardcoded([
      { path: 'testing/unit/aggregator.test.mjs', text: "currency: 'INR'" },
      { path: 'tools/analyst/find-hardcoded-defaults.mjs', text: "'INR'" },
      { path: 'README.md', text: "'INR'" },
      { path: 'Script Includes/ShiftPayAggregator.js', text: "currency: 'INR'" },
    ]);
    assert.deepEqual(hits.map((h) => h.file), ['Script Includes/ShiftPayAggregator.js']);
  });

  test('classifies the layer from the path', () => {
    assert.equal(layerOf('Manager Approval UI Widget/widget.server-script.js'), 'widget');
    assert.equal(layerOf('Script Includes/ShiftPayAggregator.js'), 'script_include');
    assert.equal(layerOf('Power BI/reconcile-monthly-totals.mjs'), 'power_bi');
    assert.equal(layerOf('tools/build-powerbi-template.py'), 'power_bi');
  });

  test('a clean file produces no hits', () => {
    assert.deepEqual(findHardcoded([{ path: 'Script Includes/X.js', text: 'var c = gr.getValue("currency");' }]), []);
  });
});

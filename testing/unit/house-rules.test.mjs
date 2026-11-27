import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findViolations } from '../../tools/lint/rules.mjs';
import { allowed } from '../../tools/lint/check-staged.mjs';

/**
 * SP-228: the house rules catch gs.log, gs.print and hard-coded sys_ids in widget,
 * Script Include and one-time source. Comments, docs and tests are not checked, and
 * the one sanctioned sys_id is allowlisted with its reason.
 */

const SI = 'Script Includes/ShiftPayCalendarRules.js';
const SYS_ID = 'bbd97549938183507f08f2a0ed03d60b';

test('gs.log in a Script Include is a violation', () => {
  const v = findViolations(SI, 'var x = 1;\ngs.log("hi");\n');
  assert.equal(v.length, 1);
  assert.equal(v[0].rule, 'no-gs-log');
  assert.equal(v[0].line, 2);
});

test('a guarded gs.print is not a house-rule violation, as CLAUDE.md allows for one-time scripts', () => {
  assert.deepEqual(findViolations('One Time Scripts/fix.js', 'if (x) gs.print("x");'), []);
});

test('a hard-coded sys_id in a widget is a violation', () => {
  const v = findViolations('Employee Calendar UI Widget/widget.server-script.js', `var scope = '${SYS_ID}';`);
  assert.equal(v[0].rule, 'no-hardcoded-sys-id');
});

test('a comment that mentions gs.log is not a violation', () => {
  assert.deepEqual(findViolations(SI, '// never use gs.log here\n * gs.log is banned\n'), []);
});

test('docs, tests and tools are not checked', () => {
  assert.deepEqual(findViolations('testing/unit/x.test.mjs', 'gs.log("x");'), []);
  assert.deepEqual(findViolations('docs/guide.md', `id ${SYS_ID}`), []);
});

test('the one sanctioned sys_id is allowed, and only for its own rule and file', () => {
  const allowlist = [{ file: 'One Time Scripts/reattribute-metadata-by-scope.js', rule: 'no-hardcoded-sys-id' }];
  const ok = { file: 'One Time Scripts/reattribute-metadata-by-scope.js', rule: 'no-hardcoded-sys-id' };
  const elsewhere = { file: 'Script Includes/Other.js', rule: 'no-hardcoded-sys-id' };
  assert.equal(allowed(ok, allowlist), true);
  assert.equal(allowed(elsewhere, allowlist), false);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sha256Hex } from '../../tools/integrity/hash.mjs';
import { appendEntry, verify } from '../../tools/integrity/runlog.mjs';

test('the SHA-256 of "abc" is the standard test vector', () => {
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('an unedited payroll file verifies as a match', () => {
  const log = appendEntry([], 'pay-2026-10.csv', 'a,b\n1,2\n', '2026-11-02T09:00:00Z');
  assert.equal(verify(log, 'pay-2026-10.csv', 'a,b\n1,2\n'), 'match');
});

test('an edited payroll file verifies as changed', () => {
  const log = appendEntry([], 'pay-2026-10.csv', 'a,b\n1,2\n', '2026-11-02T09:00:00Z');
  assert.equal(verify(log, 'pay-2026-10.csv', 'a,b\n1,3\n'), 'changed');
});

test('a file with no entry in the run log is reported as not recorded', () => {
  assert.equal(verify([], 'pay-2026-11.csv', 'a,b\n'), 'not_recorded');
});

import { buildManifest } from '../../tools/integrity/manifest.mjs';

test('the manifest lists each file as "hash  path", sorted by path', () => {
  const m = buildManifest([{ path: 'b.csv', sha256: 'bb' }, { path: 'a.csv', sha256: 'aa' }]);
  assert.equal(m, 'aa  a.csv\nbb  b.csv\n');
});

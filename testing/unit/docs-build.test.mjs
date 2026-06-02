import { test } from 'node:test';
import assert from 'node:assert/strict';
import { versionStamp } from '../../tools/docs/version.mjs';

test('a release tag with a v prefix stamps the guide with the package version', () => {
  assert.equal(versionStamp('v1.2.0', '1.2.0'), '1.2.0');
});

test('a tag that does not match the package version fails the build', () => {
  assert.throws(() => versionStamp('v1.2.1', '1.2.0'), /does not match/);
});

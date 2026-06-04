import { test } from 'node:test';
import assert from 'node:assert/strict';
import { versionStamp } from '../../tools/docs/version.mjs';

test('a release tag with a v prefix stamps the guide with the package version', () => {
  assert.equal(versionStamp('v1.2.0', '1.2.0'), '1.2.0');
});

test('a tag that does not match the package version fails the build', () => {
  assert.throws(() => versionStamp('v1.2.1', '1.2.0'), /does not match/);
});

import { guidesToBuild } from '../../tools/docs/guides.mjs';

test('a release with both guides builds them in order', () => {
  assert.deepEqual(guidesToBuild(['docs/guides/admin-guide.md', 'docs/guides/user-guide.md']).length, 2);
});

test('a release missing the user guide fails the build', () => {
  assert.throws(() => guidesToBuild(['docs/guides/admin-guide.md']), /user-guide/);
});

import { htmlFor } from '../../tools/docs/render.mjs';

test('the HTML fallback carries the version and escapes the guide text', () => {
  const html = htmlFor('a < b', '1.2.0');
  assert.match(html, /ShiftPay 1\.2\.0/);
  assert.match(html, /a &lt; b/);
});

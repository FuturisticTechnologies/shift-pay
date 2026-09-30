import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareRgba } from '../../tools/visual/compare.mjs';

const img = (w, h, v = 255) => ({ width: w, height: h, data: new Uint8Array(w * h * 4).fill(v) });

test('identical screenshots are not flagged, and a size change always is', () => {
  assert.equal(compareRgba(img(10, 10), img(10, 10)).flagged, false);
  assert.equal(compareRgba(img(10, 10), img(10, 12)).flagged, true);
});

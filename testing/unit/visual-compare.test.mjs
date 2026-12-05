import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareRgba } from '../../tools/visual/compare.mjs';

const img = (w, h, v = 255) => ({ width: w, height: h, data: new Uint8Array(w * h * 4).fill(v) });

test('identical screenshots are not flagged, and a size change always is', () => {
  assert.equal(compareRgba(img(10, 10), img(10, 10)).flagged, false);
  assert.equal(compareRgba(img(10, 10), img(10, 12)).flagged, true);
});

test('a colour shift too small to see is not a change', () => {
  const a = img(10, 10);
  const b = img(10, 10);
  for (let p = 0; p < 100; p++) b.data[p * 4] = 250; // anti-aliasing wobble on every pixel
  assert.equal(compareRgba(a, b).flagged, false);
});

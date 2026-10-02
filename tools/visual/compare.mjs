/**
 * Visual comparison (SP-240). Compares two screenshots pixel by pixel. A pixel counts as changed
 * when a channel moves by more than TOLERANCE, which absorbs anti-aliasing and font wobble. A
 * screen is flagged when more than `threshold` of its pixels changed. A size change always flags.
 */
export const TOLERANCE = 10;

export function compareRgba(a, b, threshold = 0.001) {
  if (a.width !== b.width || a.height !== b.height) {
    return { flagged: true, changedRatio: 1, reason: 'size differs' };
  }
  const total = a.width * a.height;
  let changed = 0;
  for (let p = 0; p < total; p++) {
    const i = p * 4;
    for (let c = 0; c < 4; c++) {
      if (Math.abs(a.data[i + c] - b.data[i + c]) > TOLERANCE) { changed++; break; }
    }
  }
  const ratio = changed / total;
  return { flagged: ratio > threshold, changedRatio: ratio, reason: ratio > threshold ? 'pixels changed above threshold' : 'within threshold' };
}

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { PNG } from 'pngjs';

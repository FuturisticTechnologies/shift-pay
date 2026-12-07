import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { estimateMb } from '../../tools/export-scale/estimate.mjs';
import { fits, recommend } from '../../tools/export-scale/fit.mjs';

const limits = JSON.parse(readFileSync(new URL('../../deploy/export-scale/limits.json', import.meta.url), 'utf8'));

test('a 5,000-employee export is estimated in megabytes', () => {
  assert.ok(Math.abs(estimateMb(5000, 20, 200) - 19.07) < 0.05);
});

test('a run within both limits has no failures', () => {
  assert.deepEqual(fits({ sizeMb: 4, durationSec: 120 }, limits), []);
});

test('a run over the attachment limit or the timeout is reported', () => {
  assert.deepEqual(fits({ sizeMb: 25, durationSec: 900 }, limits), ['attachment_too_large', 'timeout']);
});

test('a 25 MB file under a 10 MB limit needs three parts, not two', () => {
  assert.deepEqual(recommend(25, 10), { action: 'split', parts: 3 });
});

import { alertFor } from '../../tools/export-scale/alert.mjs';

test('a run that errored out alerts the admin even with no limit breach', () => {
  assert.equal(alertFor({ failures: [], error: 'worker crashed' }).to, 'admin');
  assert.equal(alertFor({ failures: [] }), null);
});

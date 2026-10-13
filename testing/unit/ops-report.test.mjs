import { test } from 'node:test';
import assert from 'node:assert/strict';
import { uptimePercent } from '../../tools/ops-report/build.mjs';

test('uptime is the share of ok runs, rounded to two decimals', () => {
  assert.equal(uptimePercent([{ status: 'ok' }, { status: 'ok' }, { status: 'failed' }]), 66.67);
});

test('a month with no runs has no uptime figure, not a made-up one', () => {
  assert.equal(uptimePercent([]), null);
});

import { buildReport } from '../../tools/ops-report/build.mjs';

test('the report has every section in order, and says none where a section is empty', () => {
  const md = buildReport({
    export: { result: 'success', durationMin: 12 },
    timesheets: { approved: 40, excluded: 2, submitted: 3 },
    alerts: [],
    uptime: [{ status: 'ok' }],
    releases: [],
    pipelineRuns: [{ status: 'ok' }],
  });
  const headings = md.split('\n').filter(l => l.startsWith('## ')).map(l => l.slice(3));
  assert.deepEqual(headings, ['Export', 'Timesheets', 'Alerts and incidents', 'Uptime', 'Releases', 'Pipeline health']);
  assert.match(md, /no release this month/);
});

import { assertNoPay } from '../../tools/ops-report/guard.mjs';

test('a pay amount anywhere in the input is refused', () => {
  assert.throws(() => assertNoPay({ export: { amount: 5 } }), /export.amount/);
  assert.doesNotThrow(() => assertNoPay({ export: { result: 'ok', durationMin: 3 } }));
  assert.throws(() => assertNoPay({ timesheets: { rows: [{ total_pay: 10 }] } }), /total_pay/);
});

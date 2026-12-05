import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPage, confirmedFailures } from '../../tools/uptime/synthetic-check.mjs';
import { summariseMonth } from '../../tools/uptime/monthly-report.mjs';

/**
 * SP-226: a portal page check fails on anything but a good page, an alert needs
 * the same page to fail twice, and the monthly figure counts finished runs only.
 */

const BASE = 'https://inst.example';
const PAGE = { name: 'manager dashboard', path: '/shiftpay_manager', marker: 'Approvals' };
const respond = (status, body = '') => async () => ({ status, text: async () => body });

test('a page that answers 200 with its marker passes', async () => {
  const r = await checkPage(BASE, PAGE, { fetchImpl: respond(200, '<h1>Approvals</h1>') });
  assert.equal(r.ok, true);
});

test('a redirect to login, an error status, a missing marker and a network error all fail', async () => {
  assert.equal((await checkPage(BASE, PAGE, { fetchImpl: respond(302) })).ok, false);
  assert.equal((await checkPage(BASE, PAGE, { fetchImpl: respond(503) })).reason, 'HTTP 503');
  assert.equal((await checkPage(BASE, PAGE, { fetchImpl: respond(200, 'login form') })).ok, false);
  const down = await checkPage(BASE, PAGE, { fetchImpl: async () => { throw new Error('ECONNRESET'); } });
  assert.equal(down.ok, false);
  assert.equal(down.reason, 'ECONNRESET');
});

test('an alert needs the same page to fail on both checks', () => {
  const ok = [{ name: 'login', ok: true }, { name: 'calendar', ok: true }];
  const bad = [{ name: 'login', ok: false }, { name: 'calendar', ok: true }];
  const otherPage = [{ name: 'login', ok: true }, { name: 'calendar', ok: false }];
  assert.deepEqual(confirmedFailures(bad, bad), ['login']);
  assert.deepEqual(confirmedFailures(bad, ok), []);
  assert.deepEqual(confirmedFailures(bad, otherPage), []);
});

test('monthly uptime counts finished runs in the month only', () => {
  const runs = [
    { conclusion: 'success', createdAt: '2027-01-05T10:00:00Z' },
    { conclusion: 'success', createdAt: '2027-01-06T10:00:00Z' },
    { conclusion: 'failure', createdAt: '2027-01-07T10:00:00Z' },
    { conclusion: 'cancelled', createdAt: '2027-01-08T10:00:00Z' },
    { conclusion: 'success', createdAt: '2026-12-31T10:00:00Z' },
  ];
  assert.deepEqual(summariseMonth(runs, '2027-01'), { month: '2027-01', runs: 3, passed: 2, failed: 1, uptimePercent: 66.67 });
  assert.equal(summariseMonth([], '2027-01').uptimePercent, null);
});

test('the marker is matched without regard to case', async () => {
  const r = await checkPage(BASE, PAGE, { fetchImpl: respond(200, '<h1>APPROVALS</h1>') });
  assert.equal(r.ok, true);
});

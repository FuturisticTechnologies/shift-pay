import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadScriptInclude, plain } from './load-script-include.mjs';
import { evaluateAlerts, workingDayOfMonth } from '../../tools/siem/alerts.mjs';

/**
 * SP-225: audit events reach the SIEM without pay amounts, in batches, and the
 * alert rules fire on bulk rate changes and on exports outside the scheduled day.
 */

const RULES = {
  bulkRateChange: { threshold: 5, windowMinutes: 60, severity: 'high' },
  exportOutsideSchedule: { workingDay: 3, toleranceWorkingDays: 2, severity: 'medium' },
};

function load(endpoint, requests) {
  return loadScriptInclude(['ShiftPayAuditEvents', 'ShiftPayAuditForwarder'], {
    gs: { getProperty: (_n, fallback) => endpoint ?? fallback, info() {}, warn() {} },
    sn_ws: { RESTMessageV2: undefined },
  }).ShiftPayAuditForwarder;
}

function fakeRequestFactory(sent, status = 200) {
  return () => ({
    setEndpoint(url) { this.url = url; },
    setHttpMethod() {},
    setRequestHeader() {},
    setRequestBody(body) { this.body = body; },
    execute() {
      sent.push({ url: this.url, body: this.body });
      return { getStatusCode: () => String(status) };
    },
  });
}

test('toSiemEvent keeps whitelisted fields and drops everything else', () => {
  const { ShiftPayAuditEvents } = loadScriptInclude(['ShiftPayAuditEvents']);
  const out = ShiftPayAuditEvents.toSiemEvent({
    type: 'approval', actor: 'mgr-1', subject: 'emp-9', period: '2026-11',
    occurred_on: '2026-12-02T10:00:00Z', dayAmount: 1500, secret: 'x',
  });
  assert.deepEqual(Object.keys(out).sort(), ['actor', 'occurred_on', 'period', 'subject', 'type']);
  assert.equal(out.occurred_on, '2026-12-02T10:00:00.000Z');
});

test('toSiemEvent rejects an unknown event type', () => {
  const { ShiftPayAuditEvents } = loadScriptInclude(['ShiftPayAuditEvents']);
  assert.throws(() => ShiftPayAuditEvents.toSiemEvent({ type: 'payout' }), /Unknown audit event type/);
});

test('toSiemEvent redacts a rupee amount typed into detail', () => {
  const { ShiftPayAuditEvents } = loadScriptInclude(['ShiftPayAuditEvents']);
  const out = ShiftPayAuditEvents.toSiemEvent({
    type: 'config_change', actor: 'admin', occurred_on: '2026-12-02T10:00:00Z', detail: 'rate set to INR 1500',
  });
  assert.equal(out.detail, '[redacted: looks like an amount]');
});

test('forward posts to the endpoint from the property, with no amount fields in the body', async () => {
  const sent = [];
  const Forwarder = load('https://siem.example/ingest', sent);
  const result = new Forwarder(fakeRequestFactory(sent)).forward([
    { type: 'export', actor: 'admin', occurred_on: '2026-12-03T09:00:00Z', detail: 'run 2026-11' },
  ]);
  assert.deepEqual(plain(result), { sent: 1, failed: 0 });
  assert.equal(sent[0].url, 'https://siem.example/ingest');
  assert.doesNotMatch(sent[0].body, /amount|subtotal|rate_snapshot|currency/i);
});

test('forward refuses to run when the endpoint property is not set', () => {
  const Forwarder = load('', []);
  assert.throws(() => new Forwarder(fakeRequestFactory([])).forward([]), /siem_endpoint is not set/);
});

test('forward sends 250 events as three requests of at most 100', () => {
  const sent = [];
  const Forwarder = load('https://siem.example/ingest', sent);
  const events = Array.from({ length: 250 }, (_, i) => ({
    type: 'approval', actor: 'mgr-1', occurred_on: '2026-12-02T10:00:00Z', subject: `emp-${i}`,
  }));
  const result = new Forwarder(fakeRequestFactory(sent)).forward(events);
  assert.deepEqual(sent.map(s => JSON.parse(s.body).events.length), [100, 100, 50]);
  assert.deepEqual(plain(result), { sent: 250, failed: 0 });
});

test('a rejected batch is counted as failed, not sent', () => {
  const sent = [];
  const Forwarder = load('https://siem.example/ingest', sent);
  const result = new Forwarder(fakeRequestFactory(sent, 503)).forward([
    { type: 'approval', actor: 'mgr-1', occurred_on: '2026-12-02T10:00:00Z' },
  ]);
  assert.deepEqual(plain(result), { sent: 0, failed: 1 });
});

test('five rate changes by one actor inside an hour raise a high alert', () => {
  const events = Array.from({ length: 5 }, (_, i) => ({
    type: 'rate_change', actor: 'admin', occurred_on: `2026-12-02T10:0${i}:00Z`,
  }));
  const alerts = evaluateAlerts(events, RULES);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].severity, 'high');
});

test('four rate changes, or five spread over more than an hour, raise nothing', () => {
  const four = Array.from({ length: 4 }, (_, i) => ({ type: 'rate_change', actor: 'admin', occurred_on: `2026-12-02T10:0${i}:00Z` }));
  const spread = Array.from({ length: 5 }, (_, i) => ({ type: 'rate_change', actor: 'admin', occurred_on: `2026-12-02T${10 + i}:00:00Z` }));
  assert.equal(evaluateAlerts(four, RULES).length, 0);
  assert.equal(evaluateAlerts(spread, RULES).length, 0);
});

test('an export on the scheduled working day is quiet, one well outside it is flagged', () => {
  // December 2026: working days are 1, 2, 3 (Tue-Thu). The third is 3 Dec.
  assert.equal(workingDayOfMonth(2026, 12, 3), '2026-12-03');
  const onTime = [{ type: 'export', actor: 'admin', occurred_on: '2026-12-03T09:00:00Z' }];
  const late = [{ type: 'export', actor: 'admin', occurred_on: '2026-12-14T09:00:00Z' }];
  assert.equal(evaluateAlerts(onTime, RULES).length, 0);
  const alerts = evaluateAlerts(late, RULES);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].rule, 'exportOutsideSchedule');
});

test('toSiemEvent redacts decimal money and currency symbols, not just INR', () => {
  const { ShiftPayAuditEvents } = loadScriptInclude(['ShiftPayAuditEvents']);
  const base = { type: 'config_change', actor: 'admin', occurred_on: '2026-12-02T10:00:00Z' };
  assert.equal(ShiftPayAuditEvents.toSiemEvent({ ...base, detail: 'rate 1500.00' }).detail, '[redacted: looks like an amount]');
  assert.equal(ShiftPayAuditEvents.toSiemEvent({ ...base, detail: 'paid $40' }).detail, '[redacted: looks like an amount]');
  assert.equal(ShiftPayAuditEvents.toSiemEvent({ ...base, detail: 'Day shift updated' }).detail, 'Day shift updated');
});

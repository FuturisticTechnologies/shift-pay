#!/usr/bin/env node
/**
 * Alert rules for ShiftPay audit events (SP-225). The SIEM applies the same rules
 * to the shaped events. This module is the reference implementation, and the
 * unit tests pin it.
 *
 *   evaluateAlerts(events, rules) -> [{ rule, severity, actor, date?, message }]
 *
 * Rules come from deploy/siem/alert-rules.json.
 */

const MINUTE_MS = 60 * 1000;

// Bulk rate changes: one actor makes `threshold` or more rate changes inside a sliding window.
export function bulkRateChanges(events, { threshold, windowMinutes, severity }) {
  const byActor = new Map();
  for (const e of events) {
    if (e.type !== 'rate_change') continue;
    const times = byActor.get(e.actor) || [];
    times.push(Date.parse(e.occurred_on));
    byActor.set(e.actor, times);
  }

  const alerts = [];
  for (const [actor, times] of byActor) {
    times.sort((a, b) => a - b);
    let start = 0;
    for (let end = 0; end < times.length; end++) {
      while (times[end] - times[start] > windowMinutes * MINUTE_MS) start++;
      const inWindow = end - start + 1;
      if (inWindow >= threshold) {
        alerts.push({
          rule: 'bulkRateChange',
          severity,
          actor,
          message: `${inWindow} rate changes by ${actor} within ${windowMinutes} minutes`,
        });
        break;
      }
    }
  }
  return alerts;
}

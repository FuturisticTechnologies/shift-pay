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

// The Nth weekday of a month, as YYYY-MM-DD. Holidays are not known offline.
export function workingDayOfMonth(year, month, n) {
  let count = 0;
  for (let day = 1; day <= 31; day++) {
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCMonth() !== month - 1) break;
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      count++;
      if (count === n) return d.toISOString().slice(0, 10);
    }
  }
  throw new Error(`no working day ${n} in ${year}-${month}`);
}

// Exports run on the scheduled working day of the following month, within a tolerance.
export function exportOutsideSchedule(events, { workingDay, toleranceWorkingDays, severity }) {
  const alerts = [];
  for (const e of events) {
    if (e.type !== 'export') continue;
    const date = e.occurred_on.slice(0, 10);
    const [year, month] = date.split('-').map(Number);
    const earliest = workingDayOfMonth(year, month, Math.max(1, workingDay - toleranceWorkingDays));
    const latest = workingDayOfMonth(year, month, workingDay + toleranceWorkingDays);
    if (date < earliest || date > latest) {
      alerts.push({
        rule: 'exportOutsideSchedule',
        severity,
        actor: e.actor,
        date,
        message: `export on ${date}, expected between ${earliest} and ${latest}`,
      });
    }
  }
  return alerts;
}

export function evaluateAlerts(events, rules) {
  return [
    ...bulkRateChanges(events, rules.bulkRateChange),
    ...exportOutsideSchedule(events, rules.exportOutsideSchedule),
  ];
}

#!/usr/bin/env node
/**
 * Monthly uptime for the ShiftPay portal checks (SP-226). Counts the finished runs
 * of uptime.yml in a month and reports the share that passed.
 *
 *   node tools/uptime/monthly-report.mjs [YYYY-MM]     (default: the previous month)
 *
 * Limit: a run that GitHub skipped or delayed past the month is not counted, so a
 * gap in scheduling can make uptime look better than it was. Read the run count
 * next to the percentage. The README explains.
 */

// Pure. `runs` are { conclusion, createdAt } from `gh run list`. Cancelled and
// in-progress runs are not counted either way.
export function summariseMonth(runs, month) {
  const finished = runs.filter(r => r.createdAt.startsWith(month) && (r.conclusion === 'success' || r.conclusion === 'failure'));
  const passed = finished.filter(r => r.conclusion === 'success').length;
  const total = finished.length;
  return {
    month,
    runs: total,
    passed,
    failed: total - passed,
    uptimePercent: total ? Math.round((passed / total) * 10000) / 100 : null,
  };
}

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

function previousMonth(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 7);
}

async function main() {
  const { execFileSync } = await import('node:child_process');
  const month = process.argv[2] || previousMonth();
  const [year, mon] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, mon, 0)).toISOString().slice(0, 10);
  const json = execFileSync('gh', [
    'run', 'list', '--workflow', 'uptime.yml', '--limit', '20000',
    '--created', `${month}-01..${last}`, '--json', 'conclusion,createdAt',
  ], { encoding: 'utf8' });
  const summary = summariseMonth(JSON.parse(json), month);
  const line = summary.uptimePercent === null
    ? `Portal uptime ${month}: no finished check runs.`
    : `Portal uptime ${month}: ${summary.uptimePercent}% (${summary.passed} of ${summary.runs} check runs passed).`;
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const { appendFileSync } = await import('node:fs');
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href) {
  main().catch(err => {
    console.error(err.message);
    process.exitCode = 1;
  });
}

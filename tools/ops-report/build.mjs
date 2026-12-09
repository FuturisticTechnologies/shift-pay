import { assertNoPay } from './guard.mjs';

/**
 * Monthly operations report (SP-243). Builds the stakeholder report after each export day from
 * export, timesheet, alert, incident, uptime, release and pipeline facts. It takes counts and times
 * only: a pay amount in the input is refused, not reported.
 */
export function buildReport(input) {
  assertNoPay(input);
  return [
    '# ShiftPay operations report',
    '',
    exportSection(input.export),
    timesheetsSection(input.timesheets),
    alertsSection(input.alerts || []),
    uptimeSection(input.uptime || []),
    releasesSection(input.releases || []),
    pipelineSection(input.pipelineRuns || []),
  ].join('\n');
}

// Share of runs that were ok, as a percentage. Null when there were no runs, so an empty month is
// shown as no data rather than 0% or 100%.
export function uptimePercent(runs) {
  if (runs.length === 0) return null;
  const ok = runs.filter(r => r.status === 'ok').length;
  return Math.round((ok / runs.length) * 10000) / 100;
}

export function uptimeSection(runs) {
  const pct = uptimePercent(runs);
  return ['## Uptime', pct === null ? 'no runs this month' : `uptime: ${pct}%`, ''].join('\n');
}

export function exportSection(exp) {
  if (!exp) return ['## Export', 'no export run this month', ''].join('\n');
  return ['## Export', `result: ${exp.result}`, `duration: ${exp.durationMin} minutes`,
    `exceptions: ${exp.exceptions || 0}`, ''].join('\n');
}

export function timesheetsSection(ts) {
  return ['## Timesheets', `approved: ${ts.approved}`, `excluded: ${ts.excluded}`, `submitted: ${ts.submitted}`, ''].join('\n');
}

export function alertsSection(alerts) {
  const lines = ['## Alerts and incidents', `alerts raised: ${alerts.length}`];
  for (const a of alerts) lines.push(`- ${a.kind} (${a.severity || 'unrated'})`);
  return [...lines, ''].join('\n');
}

export function releasesSection(releases) {
  const lines = ['## Releases'];
  if (releases.length === 0) lines.push('no release this month');
  for (const r of releases) lines.push(`- ${r.version}: rehearsal ${r.rehearsal || 'not recorded'}`);
  return [...lines, ''].join('\n');
}

export function pipelineSection(runs) {
  const failed = runs.filter(r => r.status === 'failed').length;
  return ['## Pipeline health', `runs: ${runs.length}`, `failed: ${failed}`, ''].join('\n');
}

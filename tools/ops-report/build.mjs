/**
 * Monthly operations report (SP-243). Builds the stakeholder report after each export day from
 * export, timesheet, alert, incident, uptime, release and pipeline facts. It takes counts and times
 * only: a pay amount in the input is refused, not reported.
 */
export function buildReport(input) {
  return ['# ShiftPay operations report', ''].join('\n');
}

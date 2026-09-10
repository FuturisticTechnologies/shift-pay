/**
 * Alert for a rate or catalogue change that lands close to the export date (SP-248). Payroll and
 * HR are told when the effective date is within the policy window either side of the export.
 */
const DAY = 24 * 60 * 60 * 1000;

export function alertNearExport(effectiveDate, exportDate, days = 5) {
  const gap = Math.abs(Date.parse(exportDate) - Date.parse(effectiveDate)) / DAY;
  return gap <= days;
}

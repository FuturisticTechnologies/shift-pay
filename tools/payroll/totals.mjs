/**
 * Checks the payroll CSV totals against the export run log (SP-258). Amounts are integer minor units,
 * so the sum is exact and float drift cannot cause a false mismatch.
 */
export function checkTotals(rows, runLog) {
  const sum = rows.reduce((total, r) => total + r.amount_minor, 0);
  return sum === runLog.total_minor ? [] : ['totals_mismatch'];
}

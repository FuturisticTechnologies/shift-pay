/**
 * Pre-upgrade check (SP-253). Lists the customer's customised ShiftPay records that the new version
 * touches, so they can be reviewed before the upgrade overwrites them.
 */
export function preCheck(records, touched) {
  const names = new Set(touched.map(t => t.table + ':' + t.name));
  return records.filter(r => names.has(r.table + ':' + r.name) && r.customised === true);
}

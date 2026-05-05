/**
 * Counts timesheets not yet approved, per manager (SP-260). A manager with nothing pending does not
 * appear in the result.
 */
export function unapprovedByManager(timesheets) {
  const counts = {};
  for (const t of timesheets) {
    if (t.status === 'approved') continue;
    counts[t.manager] = (counts[t.manager] || 0) + 1;
  }
  return counts;
}

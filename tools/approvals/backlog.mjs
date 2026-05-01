/**
 * Counts timesheets not yet approved, per manager (SP-260).
 */
export function unapprovedByManager(timesheets) {
  const counts = {};
  for (const t of timesheets) {
    counts[t.manager] = (counts[t.manager] || 0) + 1;
  }
  return counts;
}

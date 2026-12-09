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

/**
 * Managers whose backlog is at or over the threshold (SP-260).
 */
export function thresholdBreaches(counts, threshold) {
  return Object.keys(counts).filter(m => counts[m] >= threshold);
}

/**
 * A manager missed the NF-4 reminder when they still have pending timesheets once the grace period
 * after the reminder has passed (SP-260). Dates are YYYY-MM-DD.
 */
export function missedReminder(pendingCount, reminderSentOn, today, graceDays) {
  if (pendingCount === 0 || !reminderSentOn) return false;
  const days = (Date.parse(today) - Date.parse(reminderSentOn)) / 86400000;
  return days >= graceDays;
}

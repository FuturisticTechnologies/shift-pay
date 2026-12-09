/**
 * Whether a security update has been open longer than its time limit (SP-251). Hours; default 48.
 */
export function securityOverdue(openedAt, now, limitHours = 48) {
  const hours = (Date.parse(now) - Date.parse(openedAt)) / (60 * 60 * 1000);
  return hours > limitHours;
}

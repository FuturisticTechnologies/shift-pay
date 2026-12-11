/**
 * Checks that the calendar date, the stored date and the exported period agree for one row (SP-249).
 * Returns the names of the fields that disagree. The stored date and the period are read in UTC-free
 * form, so a row logged near midnight is judged on the user's own date.
 */
import { localDate } from './localdate.mjs';

export function agree(row, zone) {
  const failures = [];
  if (localDate(row.instant, zone) !== row.storedDate) failures.push('calendar_date');
  if (row.storedDate.slice(0, 7) !== row.exportedPeriod) failures.push('period');
  return failures;
}

/**
 * NF-4 reminder timing (SP-267). The reminder fires a set number of working days before the export.
 * Working days skip weekends.
 */
const DAY = 86400000;

function isoOf(ms) { return new Date(ms).toISOString().slice(0, 10); }

export function isWorkingDay(iso) {
  const wd = new Date(iso + 'T00:00:00Z').getUTCDay();
  return wd !== 0 && wd !== 6;
}

export function reminderDate(exportDate, workingDaysBefore) {
  let ms = Date.parse(exportDate + 'T00:00:00Z');
  let left = workingDaysBefore;
  while (left > 0) {
    ms -= DAY;
    if (isWorkingDay(isoOf(ms))) left--;
  }
  return isoOf(ms);
}

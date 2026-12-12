/**
 * DORA delivery metrics (SP-254). Deployment frequency and change failure rate are shares and counts;
 * lead time and time to restore are medians in hours. A measure with nothing to measure is null,
 * not zero, so an empty month is not read as a perfect one.
 */
const HOUR = 60 * 60 * 1000;

export function deploymentFrequency(deploys, days) {
  return days > 0 ? deploys.length / days : null;
}

export function changeFailureRate(deploys) {
  if (deploys.length === 0) return null;
  return deploys.filter(d => d.failed).length / deploys.length;
}

export function median(values) {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function leadTimeHours(changes) {
  return median(changes.map(c => (Date.parse(c.deployedAt) - Date.parse(c.committedAt)) / HOUR));
}

export function timeToRestoreHours(incidents) {
  return median(incidents.map(i => (Date.parse(i.restoredAt) - Date.parse(i.openedAt)) / HOUR));
}

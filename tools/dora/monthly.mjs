/**
 * Monthly DORA figures (SP-254). Groups deploys by the month they were made in, and changes and
 * incidents by the month they landed or opened. Each month is one row for the trend dashboard.
 */
import { deploymentFrequency, changeFailureRate, leadTimeHours, timeToRestoreHours } from './metrics.mjs';

function daysIn(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function monthly(deploys, changes, incidents) {
  const months = [...new Set(deploys.map(d => d.at.slice(0, 7)))].sort();
  return months.map(month => {
    const d = deploys.filter(x => x.at.slice(0, 7) === month);
    const c = changes.filter(x => x.deployedAt.slice(0, 7) === month);
    const i = incidents.filter(x => x.openedAt.slice(0, 7) === month);
    return {
      month,
      deploymentFrequency: deploymentFrequency(d, daysIn(month)),
      changeFailureRate: changeFailureRate(d),
      leadTimeHours: leadTimeHours(c),
      timeToRestoreHours: timeToRestoreHours(i),
    };
  });
}

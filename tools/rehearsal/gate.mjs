/**
 * Go-live gate (SP-231). A release may go live only after a passed rehearsal of that
 * same version, started no more than maxAgeDays ago, in which every step passed.
 */
const DAY_MS = 24 * 60 * 60 * 1000;

export function canGoLive(records, version, now = Date.now(), maxAgeDays = 14) {
  const passed = records.filter(r => r.version === version && r.status === 'passed');
  if (passed.length === 0) return { ok: false, reason: `no passed rehearsal for ${version}` };
  const latest = passed.reduce((a, b) => (a.startedAt > b.startedAt ? a : b));
  if (now - Date.parse(latest.startedAt) > maxAgeDays * DAY_MS) {
    return { ok: false, reason: `latest passed rehearsal is older than ${maxAgeDays} days` };
  }
  return { ok: true, reason: `rehearsal of ${version} passed at ${latest.startedAt}` };
}

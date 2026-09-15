/**
 * Quarterly access review (SP-234). Lists who holds each ShiftPay role so the role owner can
 * confirm it. Access that is not confirmed within 5 working days is due for removal.
 */
const DAY = 24 * 60 * 60 * 1000;

export function addWorkingDays(from, n, holidays = []) {
  let d = new Date(from);
  let left = n;
  const off = new Set(holidays);
  while (left > 0) {
    d = new Date(d.getTime() + DAY);
    const key = d.toISOString().slice(0, 10);
    const day = d.getUTCDay();
    if (day === 0 || day === 6 || off.has(key)) continue;
    left--;
  }
  return d;
}

export function buildReview(holders, owners, now = Date.now(), holidays = []) {
  const removeBy = addWorkingDays(now, 5, holidays).toISOString().slice(0, 10);
  const rows = [];
  for (const role of Object.keys(holders)) {
    for (const user of holders[role]) {
      rows.push({ role, owner: owners[role] || 'UNASSIGNED', user, removeBy });
    }
  }
  return rows;
}

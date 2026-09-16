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

export function renderCsv(rows) {
  const head = 'role,owner,user,confirmed,remove_by';
  return [head, ...rows.map(r => [r.role, r.owner, r.user, r.confirmed ? 'yes' : 'no', r.removeBy].join(','))].join('\n') + '\n';
}

// Rows whose role owner has not confirmed them. Each one is due for removal by removeBy.
export function removalList(rows, confirmed) {
  return rows.filter(r => !confirmed.has(`${r.role}|${r.user}`));
}

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

// Usage: node tools/access/review.mjs <holders.json> <owners.json>. Prints the review as CSV.
if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const holders = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const owners = JSON.parse(readFileSync(process.argv[3], 'utf8')).owners;
  process.stdout.write(renderCsv(buildReview(holders, owners)));
}

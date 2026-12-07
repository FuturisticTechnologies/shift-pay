#!/usr/bin/env node
/**
 * Daily approval backlog check (SP-260). Reads the pending timesheets as JSON and prints each alert.
 * It only reads; it never approves or changes a timesheet.
 *
 *   node tools/approvals/monitor.mjs timesheets.json
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { unapprovedByManager, thresholdBreaches } from './backlog.mjs';

export function alerts(timesheets, threshold) {
  const counts = unapprovedByManager(timesheets);
  return thresholdBreaches(counts, threshold).map(m => ({ manager: m, pending: counts[m] }));
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const config = JSON.parse(readFileSync(new URL('../../deploy/approvals/backlog.json', import.meta.url), 'utf8'));
  const found = alerts(JSON.parse(readFileSync(process.argv[2], 'utf8')), config.thresholdUnapproved);
  for (const a of found) console.log(`ALERT ${a.manager}: ${a.pending} unapproved`);
  console.log(found.length ? `${found.length} manager(s) over the threshold` : 'no manager over the threshold');
}

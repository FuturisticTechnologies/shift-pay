/**
 * SP-274 — Shift swap and cover requests: volume, decisions, time to decision, paid hours.
 *
 * Counts the requests raised, approved, rejected and still pending by site and week,
 * measures how long a decision takes, and shows how many approved requests changed
 * the paid hours. Read-only; it takes a CSV extract and writes CSV.
 *
 * The request source is not in the repository, so it is an input.
 *
 * Input (UTF-8 CSV, header row; times 'YYYY-MM-DD HH:MM'; hours are decimals, at most 2 places):
 *   requests.csv  request_id, request_type, site, raised_on, status, decided_on,
 *                 paid_hours_before, paid_hours_after
 *                 request_type is swap or cover. status is approved, rejected or pending.
 *                 decided_on is blank for a pending request and required otherwise.
 *                 paid_hours_before and _after are the paid hours of the people affected, before
 *                 the request and after it was applied; they are required for an approved request.
 *
 * Definitions:
 *   week            the ISO week of raised_on, Monday to Sunday; week_start is the Monday.
 *   time to decision  hours from raised_on to decided_on, for approved and rejected requests.
 *                   Pending requests have no decision time and are not in the average.
 *   changed paid hours  an approved request whose hours after differ from the hours before.
 *
 * Usage:
 *   node tools/analyst/swap-requests.mjs --requests requests.csv --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv, weekStart } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';

const TYPES = ['swap', 'cover'];
const STATUSES = ['approved', 'rejected', 'pending'];
const STAMP_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

const stampMs = (s) => Date.parse(`${s.replace(' ', 'T')}:00Z`);

function stamp(value, label) {
  if (!STAMP_RE.test(value) || Number.isNaN(stampMs(value))) {
    throw new Error(`${label} "${value}" is not 'YYYY-MM-DD HH:MM'`);
  }
  return stampMs(value);
}

export function checkRequest(r) {
  const label = `request ${r.request_id}`;
  if (!TYPES.includes(r.request_type)) throw new Error(`${label}: request_type "${r.request_type}" is not swap or cover`);
  if (!STATUSES.includes(r.status)) throw new Error(`${label}: status "${r.status}" is not approved, rejected or pending`);
  const raised = stamp(r.raised_on, `${label} raised_on`);
  let minutes = null;
  if (r.status === 'pending') {
    if (r.decided_on) throw new Error(`${label}: a pending request has a decided_on`);
  } else {
    if (!r.decided_on) throw new Error(`${label}: ${r.status} but decided_on is blank`);
    minutes = (stamp(r.decided_on, `${label} decided_on`) - raised) / 60000;
    if (minutes < 0) throw new Error(`${label}: decided_on is before raised_on`);
  }
  let change = null;
  if (r.status === 'approved') {
    if (!r.paid_hours_before || !r.paid_hours_after) {
      throw new Error(`${label}: an approved request needs paid_hours_before and paid_hours_after`);
    }
    change = toMinor(r.paid_hours_after) - toMinor(r.paid_hours_before);
  }
  return { ...r, week: weekStart(r.raised_on.slice(0, 10)), minutes, change };
}

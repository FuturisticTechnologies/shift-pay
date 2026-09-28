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

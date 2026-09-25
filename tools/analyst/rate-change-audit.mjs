/**
 * SP-272 — Pay rate changes audited against the approved rate cards.
 *
 * Each rate change is compared with the approved rate card for the same grade on the
 * change's effective date. A rate that differs, a change applied late and a change never
 * applied are flagged, with the pay impact of each. Read-only; it takes CSV extracts and
 * writes CSV.
 *
 * The rate cards and the rate change history are not in the repository, so both are inputs.
 *
 * Inputs (UTF-8 CSV, header row; dates YYYY-MM-DD; money and hours are decimals, at most 2 places):
 *   rate-cards.csv    grade, effective_date, rate
 *                     The card in force on a date is the latest entry on or before it.
 *   rate-changes.csv  change_id, worker_id, grade, effective_date, applied_from,
 *                     old_rate, new_rate, hours_late, hours_at_new_rate
 *                     applied_from is the first date paid at the new rate; blank means never applied.
 *                     hours_late is the hours worked from effective_date until the change was applied,
 *                     paid at the old rate. hours_at_new_rate is the hours paid at the new rate.
 *                     Both hours columns may be blank for zero.
 *
 * Definitions (impact is what was paid minus what the card says should have been paid,
 * so a negative impact is an underpayment):
 *   RATE_DIFFERS  new_rate is not the card rate.   impact = (new_rate - card_rate) x hours_at_new_rate
 *   APPLIED_LATE  applied_from is after effective_date.
 *   NOT_APPLIED   applied_from is blank.
 *                 late impact = (old_rate - card_rate) x hours_late for both late flags.
 *   NO_CARD       no card entry for the grade on or before the effective date. No impact is
 *                 worked out; the change cannot be audited.
 *
 * Usage:
 *   node tools/analyst/rate-change-audit.mjs --rate-cards rate-cards.csv \
 *     --changes rate-changes.csv --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;

function checkDate(value, label) {
  if (!DATE_RE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    throw new Error(`${label}: "${value}" is not a date as YYYY-MM-DD`);
  }
}

export function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

// Money in minor units x hours in hundredths, back to minor units, half away from zero.
export function mulRound(minor, hundredths) {
  const product = minor * hundredths;
  const abs = product < 0n ? -product : product;
  const rounded = (abs + 50n) / 100n;
  return product < 0n ? -rounded : rounded;
}

// Cards must be passed with their rate already in minor units.
export function cardRate(cards, grade, date) {
  const found = cards.find((c) => c.grade === grade && c.effective_date <= date);
  return found ? found.rate : null;
}

const optionalHours = (v) => (v ? toMinor(v) : 0n);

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

// The card in force is the latest entry on or before the date. Rates are already in minor units.
export function cardRate(cards, grade, date) {
  const found = cards
    .filter((c) => c.grade === grade && c.effective_date <= date)
    .sort((a, b) => b.effective_date.localeCompare(a.effective_date))[0];
  return found ? found.rate : null;
}

const optionalHours = (v) => (v ? toMinor(v) : 0n);

export function auditChanges({ cards, changes }) {
  const cardRows = cards.map((c) => {
    checkDate(c.effective_date, `rate card for ${c.grade}`);
    return { grade: c.grade, effective_date: c.effective_date, rate: toMinor(c.rate) };
  });

  const rows = changes.map((ch) => {
    checkDate(ch.effective_date, `change ${ch.change_id} effective_date`);
    if (ch.applied_from) checkDate(ch.applied_from, `change ${ch.change_id} applied_from`);
    const card = cardRate(cardRows, ch.grade, ch.effective_date);
    const oldRate = toMinor(ch.old_rate);
    const newRate = toMinor(ch.new_rate);
    const hoursLate = optionalHours(ch.hours_late);
    const hoursNew = optionalHours(ch.hours_at_new_rate);

    const flags = [];
    let rateImpact = 0n;
    let lateImpact = 0n;
    if (card === null) {
      flags.push('NO_CARD');
    } else {
      if (newRate !== card) {
        flags.push('RATE_DIFFERS');
        rateImpact = mulRound(newRate - card, hoursNew);
      }
      if (!ch.applied_from) flags.push('NOT_APPLIED');
      else if (ch.applied_from > ch.effective_date) flags.push('APPLIED_LATE');
      if (flags.includes('NOT_APPLIED') || flags.includes('APPLIED_LATE')) {
        lateImpact = mulRound(oldRate - card, hoursLate);
      }
    }
    return {
      change_id: ch.change_id,
      worker_id: ch.worker_id,
      grade: ch.grade,
      effective_date: ch.effective_date,
      applied_from: ch.applied_from,
      days_late: ch.applied_from ? String(Math.max(0, daysBetween(ch.effective_date, ch.applied_from))) : '',
      card_rate: card === null ? '' : fromMinor(card),
      applied_rate: fromMinor(newRate),
      flags: flags.join(' '),
      rate_impact: fromMinor(rateImpact),
      late_impact: fromMinor(lateImpact),
      total_impact: fromMinor(rateImpact + lateImpact),
    };
  });

  const byGrade = new Map();
  for (const r of rows) {
    if (!byGrade.has(r.grade)) byGrade.set(r.grade, { grade: r.grade, changes: 0, flagged: 0, over: 0n, under: 0n });
    const g = byGrade.get(r.grade);
    g.changes += 1;
    if (r.flags) g.flagged += 1;
    const total = toMinor(r.total_impact);
    if (total > 0n) g.over += total;
    else g.under += total;
  }
  const summary = [...byGrade.values()]
    .sort((a, b) => a.grade.localeCompare(b.grade))
    .map((g) => ({
      grade: g.grade, changes: g.changes, flagged: g.flagged,
      overpaid: fromMinor(g.over), underpaid: fromMinor(g.under), net: fromMinor(g.over + g.under),
    }));
  return { rows, summary };
}

const AUDIT_COLUMNS = [
  'change_id', 'worker_id', 'grade', 'effective_date', 'applied_from', 'days_late', 'card_rate',
  'applied_rate', 'flags', 'rate_impact', 'late_impact', 'total_impact',
];
const GRADE_COLUMNS = ['grade', 'changes', 'flagged', 'overpaid', 'underpaid', 'net'];

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) throw new Error(`unexpected argument ${argv[i]}`);
    out[argv[i].slice(2)] = argv[i + 1];
    i++;
  }
  return out;
}

function main(argv) {
  const args = parseArgs(argv);
  const missing = ['rate-cards', 'changes', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const read = (p) => parseCsv(readFileSync(p, 'utf8'));
  const { rows, summary } = auditChanges({ cards: read(args['rate-cards']), changes: read(args.changes) });
  mkdirSync(args['out-dir'], { recursive: true });
  writeFileSync(join(args['out-dir'], 'rate-audit.csv'), toCsv(rows, AUDIT_COLUMNS));
  writeFileSync(join(args['out-dir'], 'rate-audit-by-grade.csv'), toCsv(summary, GRADE_COLUMNS));
  console.log(`${rows.length} rate changes audited; ${rows.filter((r) => r.flags).length} flagged.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`rate-change-audit: ${err.message}`);
    process.exit(2);
  }
}

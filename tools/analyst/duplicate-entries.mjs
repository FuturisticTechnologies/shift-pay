/**
 * SP-273 — Shifts and timesheet entries recorded twice for the same worker, start and site.
 *
 * Finds the records that repeat another record, quantifies the hours and pay they add,
 * and reports which source created each duplicate and how long after the original.
 * Read-only; it takes a CSV extract and writes CSV.
 *
 * The extract is not in the repository, so it is an input.
 *
 * Input (UTF-8 CSV, header row; times 'YYYY-MM-DD HH:MM'; hours and pay are decimals, at most 2 places):
 *   records.csv   record_id, record_type, worker_id, site, start, hours, pay, source, created_on
 *                 record_type is shift or timesheet; the two are never compared with each other.
 *                 source is the system or process that created the row; blank is reported as unknown.
 *
 * Definitions:
 *   duplicate group  two or more records of the same type with the same worker, site and start.
 *   original         the record in a group created first (ties go to the lowest record_id).
 *   duplicate        every other record in the group.
 *   affected         the hours and pay of the duplicates only. The original is not counted.
 *   pay_differs      the group's records do not all carry the same pay.
 *   gap_minutes      minutes from the original's created_on to the duplicate's.
 *
 * Usage:
 *   node tools/analyst/duplicate-entries.mjs --records records.csv --out-dir out
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv, toCsv } from './unlogged-days.mjs';
import { toMinor, fromMinor } from './export-reconcile.mjs';

const TYPES = ['shift', 'timesheet'];
const STAMP_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;
const UNKNOWN = 'unknown';

const stampMs = (s) => Date.parse(`${s.replace(' ', 'T')}:00Z`);

function checkRecord(r) {
  if (!TYPES.includes(r.record_type)) {
    throw new Error(`record ${r.record_id}: record_type "${r.record_type}" is not shift or timesheet`);
  }
  for (const f of ['start', 'created_on']) {
    if (!STAMP_RE.test(r[f]) || Number.isNaN(stampMs(r[f]))) {
      throw new Error(`record ${r.record_id}: ${f} "${r[f]}" is not 'YYYY-MM-DD HH:MM'`);
    }
  }
}

// Earliest created first; the lowest record_id breaks a tie.
const byCreation = (a, b) => a.created_on.localeCompare(b.created_on) || a.record_id.localeCompare(b.record_id);

export function findDuplicates({ records }) {
  const groups = new Map();
  for (const r of records) {
    checkRecord(r);
    const key = `${r.record_type}|${r.worker_id}|${r.site}|${r.start}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ ...r, hoursMinor: toMinor(r.hours), payMinor: toMinor(r.pay), source: r.source || UNKNOWN });
  }

  const dupGroups = [...groups.values()]
    .filter((g) => g.length > 1)
    .sort((a, b) => a[0].start.localeCompare(b[0].start) || a[0].worker_id.localeCompare(b[0].worker_id)
      || a[0].record_type.localeCompare(b[0].record_type));

  const rows = [];
  const bySource = new Map();
  let hours = 0n;
  let pay = 0n;
  let duplicates = 0;
  dupGroups.forEach((group, i) => {
    group.sort(byCreation);
    const [original] = group;
    const payDiffers = group.some((r) => r.payMinor !== original.payMinor);
    group.forEach((r, j) => {
      const isDuplicate = j > 0;
      rows.push({
        group_id: `G${String(i + 1).padStart(3, '0')}`,
        record_type: r.record_type,
        worker_id: r.worker_id,
        site: r.site,
        start: r.start,
        record_id: r.record_id,
        role: isDuplicate ? 'DUPLICATE' : 'ORIGINAL',
        source: r.source,
        created_on: r.created_on,
        gap_minutes: isDuplicate ? String(Math.round((stampMs(r.created_on) - stampMs(original.created_on)) / 60000)) : '',
        hours: fromMinor(r.hoursMinor),
        pay: fromMinor(r.payMinor),
        pay_differs: payDiffers ? 'Y' : '',
      });
      if (!isDuplicate) return;
      duplicates += 1;
      hours += r.hoursMinor;
      pay += r.payMinor;
      const k = `${original.source}|${r.source}`;
      if (!bySource.has(k)) bySource.set(k, { original_source: original.source, duplicate_source: r.source, duplicates: 0, hours: 0n, pay: 0n });
      const s = bySource.get(k);
      s.duplicates += 1;
      s.hours += r.hoursMinor;
      s.pay += r.payMinor;
    });
  });

  const sources = [...bySource.values()]
    .sort((a, b) => b.duplicates - a.duplicates || a.duplicate_source.localeCompare(b.duplicate_source) || a.original_source.localeCompare(b.original_source))
    .map((s) => ({ ...s, hours: fromMinor(s.hours), pay: fromMinor(s.pay) }));
  const totals = { groups: dupGroups.length, duplicate_records: duplicates, hours: fromMinor(hours), pay: fromMinor(pay) };
  return { rows, sources, totals };
}

const ROW_COLUMNS = [
  'group_id', 'record_type', 'worker_id', 'site', 'start', 'record_id', 'role', 'source',
  'created_on', 'gap_minutes', 'hours', 'pay', 'pay_differs',
];
const SOURCE_COLUMNS = ['original_source', 'duplicate_source', 'duplicates', 'hours', 'pay'];
const TOTAL_COLUMNS = ['groups', 'duplicate_records', 'hours', 'pay'];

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
  const missing = ['records', 'out-dir'].filter((k) => !args[k]);
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);

  const { rows, sources, totals } = findDuplicates({ records: parseCsv(readFileSync(args.records, 'utf8')) });
  mkdirSync(args['out-dir'], { recursive: true });
  writeFileSync(join(args['out-dir'], 'duplicate-entries.csv'), toCsv(rows, ROW_COLUMNS));
  writeFileSync(join(args['out-dir'], 'duplicate-by-source.csv'), toCsv(sources, SOURCE_COLUMNS));
  writeFileSync(join(args['out-dir'], 'duplicate-totals.csv'), toCsv([totals], TOTAL_COLUMNS));
  console.log(`${totals.groups} duplicate groups; ${totals.duplicate_records} duplicate records, ${totals.hours} hours, ${totals.pay} pay.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`duplicate-entries: ${err.message}`);
    process.exit(2);
  }
}

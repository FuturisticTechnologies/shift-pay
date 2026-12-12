#!/usr/bin/env node
/**
 * Mock payroll consumer (SP-258). Reads the exported CSV as the payroll system would, checks the layout
 * and the totals, and exits 1 on any problem.
 *
 *   node tools/payroll/mock-consumer.mjs export.csv run-log.json
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { checkLayout } from './handoff.mjs';
import { checkTotals } from './totals.mjs';

export function consume(csvText, layout, runLog) {
  const problems = checkLayout(csvText, layout);
  const rows = csvText.split(/\r?\n/).filter(Boolean).slice(1).map(line => {
    const cells = line.split(layout.delimiter);
    return { amount_minor: Number(cells[layout.header.indexOf('amount_minor')]) };
  });
  return problems.concat(checkTotals(rows, runLog));
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const layout = JSON.parse(readFileSync(new URL('../../deploy/payroll-handoff/layout.json', import.meta.url), 'utf8'));
  const problems = consume(readFileSync(process.argv[2], 'utf8'), layout, JSON.parse(readFileSync(process.argv[3], 'utf8')));
  for (const p of problems) console.log('FAIL ' + p);
  if (problems.length) process.exitCode = 1;
}

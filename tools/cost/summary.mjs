/**
 * Monthly pipeline cost summary (SP-235). Sums cost per month, project and environment,
 * keeping each currency separate so two currencies are never added together.
 */
export function monthlyByTag(rows) {
  const totals = new Map();
  for (const r of rows) {
    const key = [r.month, r.tags.Project, r.tags.Environment, r.currency].join('|');
    totals.set(key, (totals.get(key) || 0) + Math.round(r.amount * 100));
  }
  return [...totals.entries()].map(([key, cents]) => {
    const [month, project, environment, currency] = key.split('|');
    return { month, project, environment, currency, amount: cents / 100 };
  }).sort((a, b) => (a.month + a.project + a.environment + a.currency).localeCompare(b.month + b.project + b.environment + b.currency));
}

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

// Usage: node tools/cost/summary.mjs <cost-export.json>. Prints a markdown table.
if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const rows = monthlyByTag(JSON.parse(readFileSync(process.argv[2], 'utf8')));
  const lines = ['| Month | Project | Environment | Currency | Cost |', '|---|---|---|---|---|'];
  for (const r of rows) lines.push(`| ${r.month} | ${r.project} | ${r.environment} | ${r.currency} | ${r.amount.toFixed(2)} |`);
  process.stdout.write(lines.join('\n') + '\n');
}

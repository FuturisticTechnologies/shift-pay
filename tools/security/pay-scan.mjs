/**
 * Pay-value scan (SP-239). Flags lines that look like a pay amount, so pay values do not reach
 * logs or test evidence unnoticed. It reports where a value is, never the value itself.
 */
const CURRENCY = /(₹|£|\$|€|\b(INR|GBP|USD|EUR)\b)\s?\d[\d,]*(\.\d{1,2})?/i;
const DECIMAL = /\b\d[\d,]*\.\d{2}\b/;

export function scanText(text) {
  const hits = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (CURRENCY.test(line)) hits.push({ line: i + 1, kind: 'currency' });
    else if (DECIMAL.test(line)) hits.push({ line: i + 1, kind: 'decimal' });
  });
  return hits;
}

export function scanFiles(files, read) {
  const report = {};
  for (const file of files) {
    const hits = scanText(read(file));
    if (hits.length) report[file] = hits;
  }
  return report;
}

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

// Usage: node tools/security/pay-scan.mjs [files...]. With no files, scans the test evidence under testing/.
// Evidence is results folders, logs and CSV files. Lockfiles and binaries are not evidence.
const isEvidence = f => f.indexOf('results/') !== -1 || f.endsWith('.log') || f.endsWith('.csv');
if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const files = process.argv.length > 2
    ? process.argv.slice(2)
    : execFileSync('git', ['ls-files', 'testing'], { encoding: 'utf8' }).split('\n').filter(isEvidence);
  const report = scanFiles(files, f => readFileSync(f, 'utf8'));
  for (const [file, hits] of Object.entries(report)) {
    for (const h of hits) console.log(`${file}:${h.line}: pay-looking ${h.kind} value`);
  }
  if (Object.keys(report).length) process.exitCode = 1;
}

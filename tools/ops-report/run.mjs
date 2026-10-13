#!/usr/bin/env node
/**
 * Prints the monthly operations report for a facts file (SP-243).
 *
 *   node tools/ops-report/run.mjs month-facts.json > ops-report.md
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { buildReport } from './build.mjs';

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const facts = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  process.stdout.write(buildReport(facts));
}

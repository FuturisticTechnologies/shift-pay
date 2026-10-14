/**
 * SP-163 — Record every hard-coded currency or locale default in the code.
 *
 * Reads the source at a git ref (default origin/main), so the record names the
 * exact state it describes, and writes one CSV row per hit. Re-run it after
 * each change to see what is left.
 *
 * Hits are candidates, not verdicts: a symbol map that only formats a value
 * the caller already has is a display table, while a 'INR' fallback is a
 * default that silently wins. The `kind` column lets the reviewer tell them apart.
 *
 * Skipped: testing/ (fixtures), tools/analyst/ (this tool), documentation and
 * binary files.
 *
 * Usage:
 *   node tools/analyst/find-hardcoded-defaults.mjs --ref origin/main --out-dir out
 */

import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { toCsv } from './unlogged-days.mjs';

export const PATTERNS = [
  { kind: 'currency_code_default', re: /['"]INR['"]/ },
  { kind: 'currency_symbol', re: /₹|£|€/ },
  { kind: 'locale', re: /['"](en-IN|en-GB|en-US)['"]/ },
  { kind: 'timezone', re: /Asia\/Kolkata|Europe\/London/ },
];

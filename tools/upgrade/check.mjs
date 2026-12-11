#!/usr/bin/env node
/**
 * Upgrade check command (SP-253).
 *
 *   node tools/upgrade/check.mjs pre  records.json      lists customised records the upgrade touches
 *   node tools/upgrade/check.mjs post update-set.json   lists updates the upgrade skipped
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { preCheck } from './pre-check.mjs';
import { skippedUpdates } from './post-check.mjs';

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const [mode, file] = process.argv.slice(2);
  const data = JSON.parse(readFileSync(file, 'utf8'));
  if (mode === 'pre') {
    const touched = JSON.parse(readFileSync(new URL('../../deploy/upgrade/touched.json', import.meta.url), 'utf8')).touches;
    console.log(JSON.stringify(preCheck(data, touched), null, 2));
  } else if (mode === 'post') {
    const skipped = skippedUpdates(data);
    console.log(JSON.stringify(skipped, null, 2));
    if (skipped.length) process.exitCode = 1;
  } else {
    console.error('usage: check.mjs pre|post <file>');
    process.exit(2);
  }
}

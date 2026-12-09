#!/usr/bin/env node
/**
 * Writes a SHA256SUMS manifest for the files given (SP-250).
 *
 *   node tools/integrity/cli.mjs manifest release/shiftpay-1.0.0.zip > SHA256SUMS
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { hashFile } from './hash.mjs';
import { buildManifest } from './manifest.mjs';

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const [cmd, ...files] = process.argv.slice(2);
  if (cmd !== 'manifest' || files.length === 0) {
    console.error('usage: cli.mjs manifest <file>...');
    process.exit(2);
  }
  process.stdout.write(buildManifest(files.map(path => ({ path, sha256: hashFile(path) }))));
}

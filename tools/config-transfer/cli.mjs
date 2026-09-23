/**
 * Configuration export and import (SP-237). Export reads the configuration tables and properties
 * from an instance. Import previews the change, and writes nothing unless --apply is given.
 *
 *   node tools/config-transfer/cli.mjs export bundle.json
 *   node tools/config-transfer/cli.mjs import bundle.json            preview only
 *   node tools/config-transfer/cli.mjs import bundle.json --apply
 */
import { readFileSync } from 'node:fs';

export function parseArgs(argv) {
  const [mode, file, ...flags] = argv;
  if (!['export', 'import'].includes(mode) || !file) throw new Error('usage: cli.mjs export|import <file> [--apply]');
  return { mode, file, apply: flags.includes('--apply') };
}

export function readBundle(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

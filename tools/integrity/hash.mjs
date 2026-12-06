/**
 * SHA-256 of a file's bytes, as lowercase hex (SP-250). Used for payroll CSVs and release packages.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export function sha256Hex(content) {
  return createHash('sha256').update(content).digest('hex');
}

export function hashFile(path) {
  return sha256Hex(readFileSync(path));
}

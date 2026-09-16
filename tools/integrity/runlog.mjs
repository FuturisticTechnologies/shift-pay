/**
 * Run-log entries that record a checksum for each payroll CSV (SP-250). A later edit to the file
 * changes its hash, so verify reports it as changed.
 */
import { sha256Hex } from './hash.mjs';

export function appendEntry(log, file, content, recordedOn) {
  return [...log, { file, sha256: sha256Hex(content), recordedOn }];
}

export function verify(log, file, content) {
  const entry = log.find(e => e.file === file);
  if (!entry) return 'not_recorded';
  return sha256Hex(content) === entry.sha256 ? 'match' : 'changed';
}

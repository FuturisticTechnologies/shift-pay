/**
 * Compares a snapshot taken before a restore with one taken after it (SP-246). A table matches when
 * its row count and checksum are both the same. A table missing from either snapshot is a mismatch.
 * Returns the tables that differ.
 */
export const TABLES = ['submissions', 'approvals', 'co_entitlements', 'export_runs', 'attachments'];

export function compareSnapshots(before, after) {
  const mismatched = [];
  for (const t of TABLES) {
    const a = before[t], b = after[t];
    if (!a || !b || a.count !== b.count || a.checksum !== b.checksum) mismatched.push(t);
  }
  return mismatched;
}

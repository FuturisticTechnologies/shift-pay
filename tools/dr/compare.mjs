/**
 * Compares a snapshot taken before a restore with one taken after it (SP-246). A table matches when
 * its row count and checksum are both the same. Returns the tables that differ.
 */
export const TABLES = ['submissions', 'approvals', 'co_entitlements', 'export_runs', 'attachments'];

export function compareSnapshots(before, after) {
  const mismatched = [];
  for (const t of TABLES) {
    if (before[t].count !== after[t].count || before[t].checksum !== after[t].checksum) mismatched.push(t);
  }
  return mismatched;
}

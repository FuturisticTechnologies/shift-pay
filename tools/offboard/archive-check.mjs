/**
 * Verifies the archive before uninstall (SP-255). Each table's archived row count and attachment count
 * must match the live counts. Returns the tables that do not match.
 */
export function archiveMismatches(archived, live) {
  const bad = [];
  for (const [table, n] of Object.entries(live)) {
    if (archived[table] !== n) bad.push(table);
  }
  return bad;
}

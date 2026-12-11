/**
 * Leftovers after uninstall (SP-255). Lists any job, notification or role still present, and any
 * record whose parent was removed, so nothing is left behind.
 */
export function leftovers(snapshot) {
  const out = [];
  for (const kind of ['jobs', 'notifications', 'roles']) {
    for (const name of snapshot[kind] || []) out.push({ kind, name });
  }
  return out;
}

export function orphanRows(records, parentIds) {
  const parents = new Set(parentIds);
  return records.filter(r => r.parent && !parents.has(r.parent));
}

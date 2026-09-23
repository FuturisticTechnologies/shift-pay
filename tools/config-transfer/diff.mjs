/**
 * Change preview (SP-237). Shows what importing a bundle would add, change and remove, per table
 * and per property, before anything is applied.
 */
export function previewDiff(current, incoming) {
  const tables = {};
  for (const name of new Set([...Object.keys(current.tables), ...Object.keys(incoming.tables)])) {
    const before = new Map((current.tables[name] || []).map(r => [r.sys_id, JSON.stringify(r)]));
    const after = new Map((incoming.tables[name] || []).map(r => [r.sys_id, JSON.stringify(r)]));
    tables[name] = {
      added: [...after.keys()].filter(k => !before.has(k)).length,
      removed: [...before.keys()].filter(k => !after.has(k)).length,
      changed: [...after.keys()].filter(k => before.has(k) && before.get(k) !== after.get(k)).length,
    };
  }
  const props = {};
  for (const name of new Set([...Object.keys(current.properties), ...Object.keys(incoming.properties)])) {
    if (current.properties[name] === incoming.properties[name]) continue;
    props[name] = { from: current.properties[name] ?? null, to: incoming.properties[name] ?? null };
  }
  return { tables, properties: props };
}

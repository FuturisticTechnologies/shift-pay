/**
 * Before and after values for an approved change (SP-248). Only the fields that differ are
 * recorded, so the audit line shows what moved and not the whole record.
 */
export function diffValues(before, after) {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  return keys
    .filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
    .map(k => ({ field: k, before: before[k], after: after[k] }));
}

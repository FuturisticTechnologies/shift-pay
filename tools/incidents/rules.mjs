/**
 * Alert-to-incident rules for ShiftPay (SP-229). Dependency-free, so the workflows
 * and the unit tests run the same functions.
 */
export const SEVERITY = {
  export_failure: { label: 'P1', urgency: 1, impact: 1 },
  portal_down: { label: 'P2', urgency: 2, impact: 2 },
  performance_breach: { label: 'P3', urgency: 3, impact: 3 },
};

// An alert kind with no rule raises nothing: a guessed severity is worse than none.
export function severityFor(kind) {
  const rule = SEVERITY[kind];
  if (!rule) throw new Error(`unknown alert kind "${kind}": no severity rule, so no incident is raised`);
  return rule;
}

// Repeat alerts for the same kind and source share a key, and so share one open incident.
export function dedupeKey(kind, source) {
  severityFor(kind);
  return `shiftpay:${kind}:${source}`;
}

// Pure decision: add to the open incident that has this key, or create a new one.
export function planRaise(alert, openIncidents) {
  const key = dedupeKey(alert.kind, alert.source);
  const open = openIncidents.find(i => i.correlation_id === key);
  return open ? { action: 'update', sys_id: open.sys_id, key } : { action: 'create', key };
}

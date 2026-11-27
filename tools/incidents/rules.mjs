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

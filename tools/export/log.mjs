/**
 * Before and after totals for a re-run (SP-252), written to the audit log. The re-run is refused if
 * the totals would change without a reason, so the log always shows both sides.
 */
export function totalsEntry({ month, before, after, reason, admin, at }) {
  return { month, before, after, changed: before !== after, reason, admin, at };
}

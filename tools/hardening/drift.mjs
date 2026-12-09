/**
 * Drift from the hardening baseline (SP-263). Returns the top-level settings that differ from the
 * baseline. A setting that is an object or a list is compared by its content, not by identity.
 */
export function drift(baseline, actual) {
  return Object.keys(baseline).filter(k => JSON.stringify(baseline[k]) !== JSON.stringify(actual[k]));
}

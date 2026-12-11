/**
 * Weekly drift report (SP-263). Lists each unapproved drift with the baseline and the instance value.
 */
export function renderDrift(baseline, actual, unapproved) {
  const lines = ['# Hardening drift', ''];
  if (unapproved.length === 0) lines.push('No unapproved drift.');
  for (const k of unapproved) {
    lines.push(`- ${k}: baseline ${JSON.stringify(baseline[k])}, instance ${JSON.stringify(actual[k])}`);
  }
  return lines.join('\n') + '\n';
}

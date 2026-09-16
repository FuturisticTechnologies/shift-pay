/**
 * Monthly pipeline cost summary (SP-235). Sums cost per month, project and environment,
 * keeping each currency separate so two currencies are never added together.
 */
export function monthlyByTag(rows) {
  const totals = new Map();
  for (const r of rows) {
    const key = [r.month, r.tags.Project, r.tags.Environment, r.currency].join('|');
    totals.set(key, (totals.get(key) || 0) + Math.round(r.amount * 100));
  }
  return [...totals.entries()].map(([key, cents]) => {
    const [month, project, environment, currency] = key.split('|');
    return { month, project, environment, currency, amount: cents / 100 };
  }).sort((a, b) => (a.month + a.project + a.environment + a.currency).localeCompare(b.month + b.project + b.environment + b.currency));
}

/**
 * Savings suggestions for the pipeline (SP-235). Each suggestion names the usage that
 * triggered it, so the PO can see why it was made.
 */
export const IDLE_RUNNER_MINUTES_PER_DAY = 120;

export function suggestions(usage) {
  const out = [];
  if (usage.runnerIdleMinutesPerDay > IDLE_RUNNER_MINUTES_PER_DAY) {
    out.push({ saving: 'shut idle self-hosted runners outside working hours', because: `runners sat idle ${usage.runnerIdleMinutesPerDay} minutes a day` });
  }
  if (usage.storage && usage.storage.lifecycleRule === false) {
    out.push({ saving: 'add a lifecycle rule that expires old artifact versions', because: 'the artifact bucket has no lifecycle rule' });
  }
  return out;
}

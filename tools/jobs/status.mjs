/**
 * Scheduled-job status (SP-232). Flags a job that is disabled, overdue (its next run is
 * past the grace period), failed, or running long (over its max duration).
 */
const MIN = 60 * 1000;

export function classify(job, lastRun, now) {
  if (!job.enabled) return { status: 'disabled', next: null };
  if (!lastRun) return { status: 'overdue', next: null };
  const started = Date.parse(lastRun.startedAt);
  const next = started + job.interval_minutes * MIN;
  if (lastRun.status === 'running') {
    const elapsed = (now - started) / MIN;
    return { status: elapsed > job.max_minutes ? 'long_running' : 'running', next };
  }
  if (now > next + job.grace_minutes * MIN) return { status: 'overdue', next };
  const duration = (Date.parse(lastRun.finishedAt) - started) / MIN;
  if (duration > job.max_minutes) return { status: 'long_running', next };
  return { status: lastRun.status === 'failed' ? 'failed' : 'ok', next };
}

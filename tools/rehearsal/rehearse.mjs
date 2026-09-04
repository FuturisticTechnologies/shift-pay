/**
 * Release dress rehearsal (SP-231). Runs the release steps in order on a masked
 * production-like clone and records each step's timing and outcome. It stops at the
 * first failure, and marks the steps after it as not run: a rehearsal that skipped a
 * step is not a rehearsal.
 */
export async function runSteps(steps, run, clock = Date.now) {
  const started = clock();
  const record = { startedAt: new Date(started).toISOString(), steps: [], status: 'passed' };
  for (let i = 0; i < steps.length; i++) {
    const t0 = clock();
    try {
      await run(steps[i]);
      record.steps.push({ name: steps[i].name, status: 'passed', ms: clock() - t0 });
    } catch (err) {
      record.steps.push({ name: steps[i].name, status: 'failed', ms: clock() - t0, error: String((err && err.message) || err) });
      record.status = 'failed';
      for (const rest of steps.slice(i + 1)) record.steps.push({ name: rest.name, status: 'not_run' });
      break;
    }
  }
  record.ms = clock() - started;
  return record;
}

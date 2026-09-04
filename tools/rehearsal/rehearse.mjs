/**
 * Release dress rehearsal (SP-231). Runs the release steps in order on a masked
 * production-like clone and records each step's timing and outcome.
 */
export async function runSteps(steps, run, clock = Date.now) {
  const started = clock();
  const record = { startedAt: new Date(started).toISOString(), steps: [], status: 'passed' };
  for (const step of steps) {
    const t0 = clock();
    await run(step);
    record.steps.push({ name: step.name, status: 'passed', ms: clock() - t0 });
  }
  record.ms = clock() - started;
  return record;
}

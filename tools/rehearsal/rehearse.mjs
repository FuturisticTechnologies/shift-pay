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

import { execFile } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// A step with no command is an error, so an unconfigured environment cannot pass a rehearsal.
function runCommand(step) {
  if (!step.command) return Promise.reject(new Error(`step ${step.name} is not configured in deploy/rehearsal/steps.json`));
  return new Promise((ok, fail) => {
    execFile(step.command[0], step.command.slice(1), { timeout: 30 * 60 * 1000 }, (err, stdout) => {
      if (err) return fail(new Error(`${step.name} exited with ${err.code ?? 'an error'}`));
      ok(stdout);
    });
  });
}

async function main() {
  const version = process.env.REHEARSAL_VERSION;
  if (!version) throw new Error('REHEARSAL_VERSION is required');
  const steps = JSON.parse(readFileSync(join(ROOT, 'deploy', 'rehearsal', 'steps.json'), 'utf8')).steps;
  const record = { version, ...(await runSteps(steps, runCommand)) };
  mkdirSync('rehearsal-out', { recursive: true });
  writeFileSync('rehearsal-out/record.json', JSON.stringify(record, null, 2));
  console.log(`rehearsal ${record.status} for ${version} in ${record.ms} ms`);
  if (record.status !== 'passed') process.exitCode = 1;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch(err => { console.error(err.message); process.exitCode = 1; });
}

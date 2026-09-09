/**
 * Scheduled-job dashboard (SP-232). Builds one row per job from the inventory and the
 * latest run of each, and renders them as a markdown table.
 */
import { classify } from './status.mjs';

export function summarise(inventory, lastRunByName, now = Date.now()) {
  return inventory.map(job => {
    const lastRun = lastRunByName[job.name] || null;
    const { status, next } = classify(job, lastRun, now);
    const duration = lastRun && lastRun.finishedAt
      ? Math.round((Date.parse(lastRun.finishedAt) - Date.parse(lastRun.startedAt)) / 60000)
      : null;
    return {
      job: job.name,
      owner: job.owner,
      schedule: job.schedule,
      lastRun: lastRun ? lastRun.startedAt : '-',
      nextRun: next ? new Date(next).toISOString() : '-',
      durationMin: duration === null ? '-' : duration,
      status,
    };
  });
}

export function renderMarkdown(rows) {
  const head = '| Job | Owner | Schedule | Last run | Next run | Duration (min) | Status |';
  const rule = '|---|---|---|---|---|---|---|';
  const body = rows.map(r => `| ${r.job} | ${r.owner} | ${r.schedule} | ${r.lastRun} | ${r.nextRun} | ${r.durationMin} | ${r.status} |`);
  return [head, rule, ...body].join('\n') + '\n';
}

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// Usage: node tools/jobs/dashboard.mjs <runs.json>. runs.json maps job name to its latest run.
if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const inventory = JSON.parse(readFileSync(join(ROOT, 'deploy', 'jobs', 'inventory.json'), 'utf8')).jobs;
  const runs = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : {};
  process.stdout.write(renderMarkdown(summarise(inventory, runs)));
}

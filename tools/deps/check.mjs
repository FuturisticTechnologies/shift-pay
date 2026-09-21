#!/usr/bin/env node
/**
 * Checks the Renovate config against the update policy (SP-251). Returns the problems found.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export function problems(cfg) {
  const p = [];
  if (cfg.platformAutomerge !== true) p.push('platformAutomerge_off');
  if (!Array.isArray(cfg.schedule) || !cfg.schedule.some(s => /monday/.test(s))) p.push('weekly_schedule_missing');
  if (!cfg.vulnerabilityAlerts || !cfg.vulnerabilityAlerts.schedule) p.push('security_schedule_missing');
  return p;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const found = problems(JSON.parse(readFileSync(process.argv[2] ?? '.github/renovate.json', 'utf8')));
  for (const p of found) console.log('FAIL ' + p);
  if (found.length) process.exitCode = 1;
}

#!/usr/bin/env node
/**
 * Prints the onboarding plan for a customer config (SP-247). Dry run only: applying the steps is
 * not wired yet, so --apply is refused rather than silently ignored.
 *
 *   node tools/onboard/run.mjs deploy/onboard/config.example.json
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { buildPlan } from './plan.mjs';
import { mapRoles } from './roles.mjs';

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--apply')) {
    console.error('--apply is not wired yet. Run the steps by hand and sign off the checklist.');
    process.exit(2);
  }
  const config = JSON.parse(readFileSync(args[0], 'utf8'));
  const plan = buildPlan(config);
  console.log(JSON.stringify({ customer: config.customer, plan }, null, 2));
}

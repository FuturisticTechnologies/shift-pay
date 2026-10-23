#!/usr/bin/env node
/**
 * Post-deployment checks for ShiftPay: a smoke test of the portal pages, then the
 * ATF suite. Exit 0 only when both pass. A non-zero exit starts the rollback job
 * in .github/workflows/post-deploy-rollback.yml.
 *
 *   node tools/rollback/post-deploy-checks.mjs
 *
 * Environment:
 *   SHIFTPAY_BASE_URL     instance base URL, e.g. https://<instance>.service-now.com (required)
 *   SHIFTPAY_SMOKE_PATHS  comma-separated portal paths (default: /shiftpay)
 *   SHIFTPAY_ATF_CMD      command that runs the ATF suite; exit 0 = pass.
 *                         Unset skips the ATF stage with a warning.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const DEFAULT_PATHS = ['/shiftpay'];

// Returns the failures (empty = pass). A redirect is a pass: a logged-out portal
// page normally answers 302 to the login page.
export async function smokeCheck(baseUrl, paths, fetchImpl = fetch, timeoutMs = 10000) {
  const failures = [];
  for (const path of paths) {
    const url = new URL(path, baseUrl).toString();
    try {
      const res = await fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
      if (res.status >= 500) failures.push(`${url} returned ${res.status}`);
    } catch (err) {
      failures.push(`${url} failed: ${err.message}`);
    }
  }
  return failures;
}

export function runAtf(command) {
  return new Promise((resolvePromise, reject) => {
    const [bin, ...args] = command.trim().split(/\s+/);
    const child = spawn(bin, args, { stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', code => (code === 0 ? resolvePromise() : reject(new Error(`ATF exited with code ${code}`))));
  });
}

async function main() {
  const base = process.env.SHIFTPAY_BASE_URL;
  if (!base) {
    console.error('SHIFTPAY_BASE_URL is required.');
    process.exitCode = 1;
    return;
  }
  const paths = process.env.SHIFTPAY_SMOKE_PATHS
    ? process.env.SHIFTPAY_SMOKE_PATHS.split(',').map(p => p.trim()).filter(Boolean)
    : DEFAULT_PATHS;

  const smokeFailures = await smokeCheck(base, paths);
  if (smokeFailures.length) {
    smokeFailures.forEach(f => console.error(`smoke: ${f}`));
    process.exitCode = 1;
    return;
  }
  console.log(`smoke: ${paths.length} page(s) ok`);

  const atf = process.env.SHIFTPAY_ATF_CMD;
  if (!atf || !atf.trim()) {
    console.warn('atf: SHIFTPAY_ATF_CMD not set, ATF stage skipped');
    return;
  }
  try {
    await runAtf(atf);
    console.log('atf: passed');
  } catch (err) {
    console.error(`atf: ${err.message}`);
    process.exitCode = 1;
  }
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) main();

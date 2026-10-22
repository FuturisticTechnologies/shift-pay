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


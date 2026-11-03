#!/usr/bin/env node
/**
 * Synthetic uptime check for the ShiftPay portal pages (SP-226). Loads the login,
 * employee calendar and manager dashboard as the test user. Scheduled every five
 * minutes by .github/workflows/uptime.yml. Alerts only when the same page fails
 * twice in a row.
 *
 *   node tools/uptime/synthetic-check.mjs
 *
 * Environment:
 *   SHIFTPAY_BASE_URL        instance base URL (required)
 *   SHIFTPAY_PAGES           JSON list: [{ "name", "path", "marker" }] (required)
 *   SHIFTPAY_SESSION_COOKIE  the test user's session cookie (secret). Needed for logged-in pages
 *   NOTIFY_WEBHOOK_URL       optional. Receives { text } when an alert fires
 */

export const TIMEOUT_MS = 15 * 1000;

// One page check. A redirect counts as a failure: for a logged-in page, a redirect to
// the login form means the test session has died, which is exactly what this must catch.
export async function checkPage(baseUrl, page, { cookie, fetchImpl = fetch, timeoutMs = TIMEOUT_MS, now = Date.now } = {}) {
  const url = new URL(page.path, baseUrl).toString();
  const started = now();
  try {
    const res = await fetchImpl(url, {
      headers: cookie ? { Cookie: cookie } : {},
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const ms = now() - started;
    if (res.status !== 200) return { name: page.name, url, ok: false, status: res.status, ms, reason: `HTTP ${res.status}` };
    const body = await res.text();
    if (page.marker && !body.includes(page.marker)) {
      return { name: page.name, url, ok: false, status: 200, ms, reason: `marker "${page.marker}" not found` };
    }
    return { name: page.name, url, ok: true, status: 200, ms };
  } catch (err) {
    return { name: page.name, url, ok: false, status: 0, ms: now() - started, reason: err.message };
  }
}

export async function runPages(baseUrl, pages, opts = {}) {
  const results = [];
  for (const page of pages) results.push(await checkPage(baseUrl, page, opts));
  return results;
}

export function failedNames(results) {
  return results.filter(r => !r.ok).map(r => r.name);
}

// Alert only on a page that failed both the first and the second check.
export function confirmedFailures(first, second) {
  const failedFirst = new Set(failedNames(first));
  return failedNames(second).filter(name => failedFirst.has(name));
}

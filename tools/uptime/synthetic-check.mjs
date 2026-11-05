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
    if (page.marker && !body.toLowerCase().includes(page.marker.toLowerCase())) {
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

export const RETRY_DELAY_MS = 60 * 1000;

async function notify(text) {
  const url = process.env.NOTIFY_WEBHOOK_URL;
  if (!url) return;
  await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text }),
  }).catch(err => console.error(`notify: ${err.message}`));
}

async function main() {
  const base = process.env.SHIFTPAY_BASE_URL;
  let pages = [];
  try {
    pages = JSON.parse(process.env.SHIFTPAY_PAGES || '[]');
  } catch (err) {
    console.error(`SHIFTPAY_PAGES is not valid JSON: ${err.message}`);
    process.exitCode = 1;
    return;
  }
  if (!base || pages.length === 0) {
    console.error('SHIFTPAY_BASE_URL and SHIFTPAY_PAGES are required.');
    process.exitCode = 1;
    return;
  }
  const opts = { cookie: process.env.SHIFTPAY_SESSION_COOKIE };

  const first = await runPages(base, pages, opts);
  if (failedNames(first).length === 0) {
    console.log(`uptime: ${pages.length} page(s) ok`);
    return;
  }
  console.warn(`uptime: first check failed for ${failedNames(first).join(', ')}; re-checking in 60 s`);
  await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS));

  const second = await runPages(base, pages, opts);
  const confirmed = confirmedFailures(first, second);
  if (confirmed.length === 0) {
    console.log('uptime: recovered on re-check, no alert');
    return;
  }
  const detail = second.filter(r => confirmed.includes(r.name)).map(r => `${r.name}: ${r.reason}`).join('; ');
  console.error(`uptime: ALERT, two failed checks in a row: ${detail}`);
  await notify(`ShiftPay portal check failed twice in a row. ${detail}`);
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href) {
  main();
}

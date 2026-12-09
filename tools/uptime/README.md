# Synthetic uptime for the portal pages

`uptime.yml` loads the ShiftPay portal pages as the test user every five minutes.
`uptime-report.yml` prints the monthly uptime on the 1st of each month.

## What a check is

For each page in `SHIFTPAY_PAGES`, the check requests the page with the test user's
session cookie. A page passes when it answers **200** and the body contains its
`marker`, compared without regard to case. Anything else fails: a redirect to the
login form (the session has died), an error status, a missing marker, or a timeout.

## When it alerts

A run does one check, and if any page fails it waits 60 seconds and checks again.
It alerts only when the **same page fails both checks**. A single slow or unlucky
request does not page anyone. A run that fails sends a message to `NOTIFY_WEBHOOK_URL`.

## Configuration

| Name | Kind | Purpose |
|---|---|---|
| `SHIFTPAY_BASE_URL` | variable | Instance base URL |
| `SHIFTPAY_UPTIME_PAGES` | variable | JSON list of pages: `[{"name": "...", "path": "...", "marker": "..."}]`. Paths are the Service Portal page URLs. Markers are text the page always shows when it works |
| `SHIFTPAY_UPTIME_COOKIE` | secret | The test user's session cookie, for the logged-in pages |
| `NOTIFY_WEBHOOK_URL` | secret | Team channel webhook. Optional |

The test user is a dedicated account with no shift data of its own, so the checks
read pages without changing anything. Its session cookie expires. When it does, the
logged-in pages fail and the alert fires. Treat that alert as "rotate the test
session cookie", not as a portal outage.

## Monthly report

`uptime-report.yml` counts the finished runs of `uptime.yml` in the month, using the
GitHub Actions run history, and prints the share that passed. Read the run count
next to the percentage. GitHub can delay or skip scheduled runs, and a skipped run is
not counted, so a gap in scheduling makes uptime look better than it was.

## Limits

- Scheduled runs run at GitHub's pace, not to the second. "Every five minutes" is the
  intent, and the actual interval can be longer.
- The check runs from GitHub's network. It does not show what users on the corporate
  network see.
- The five-minute monitoring is not a substitute for the SP-229 alert routing, which
  maps the failures to incidents.

## Running it by hand

```
SHIFTPAY_BASE_URL=https://<instance>.service-now.com \
SHIFTPAY_PAGES='[{"name":"login","path":"/","marker":"ServiceNow"}]' \
node tools/uptime/synthetic-check.mjs

node tools/uptime/monthly-report.mjs 2027-01      # needs the gh CLI, authenticated
```

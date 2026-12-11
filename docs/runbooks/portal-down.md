# Runbook: portal pages failing (P2)

**Trigger.** The synthetic check failed twice in a row for a portal page (`uptime.yml`).

1. Open the run log and read which page failed and why: a status code, a missing marker,
   or a timeout.
2. A redirect to the login form, or a 401 or 403, usually means the test session cookie
   has expired. Rotate `SHIFTPAY_UPTIME_COOKIE` and re-run the check before anything else.
3. If the cookie is valid, check the instance status and the portal widgets' recent
   changes. Roll back with `post-deploy-rollback.yml` if a release is the cause.
4. Close this incident once two checks pass in a row.

# Incidents from ShiftPay alerts

Alerts raise incidents automatically, with one fixed severity per kind.

| Alert kind | Severity | Raised by | Runbook |
|---|---|---|---|
| `export_failure` | P1 | Payroll export run (ServiceNow side, see below) | `docs/runbooks/export-failure.md` |
| `portal_down` | P2 | `uptime.yml`, after two failed checks in a row | `docs/runbooks/portal-down.md` |
| `performance_breach` | P3 | Nothing in this repo yet | `docs/runbooks/performance-breach.md` |

## Duplicates

Each alert has a key, `shiftpay:<kind>:<source>`, stored in the incident's
`correlation_id`. A repeat alert with the same key adds a work note to the open
incident. It does not create a second one. A closed incident is never reopened by a
repeat: the next alert opens a new one.

## Setup

- `SHIFTPAY_INCIDENT_USER` and `SHIFTPAY_INCIDENT_PASSWORD` (secrets): an account allowed
  to create and update incidents on the instance.
- `SHIFTPAY_BASE_URL` (variable): the instance.

## What is not wired

- **Export failures** are produced inside ServiceNow, by the export notifier. This repo
  cannot raise them from GitHub. Route the notifier's exception event to
  `raise-incident.mjs` on the instance, or create the incident from the same rule on
  the instance, before relying on this for P1.
- **Performance breaches** have no source in this repo. The runbook exists so the first
  alert has somewhere to go.

## Running it by hand

```
ALERT_KIND=portal_down ALERT_SOURCE=test ALERT_MESSAGE="test alert" \
SHIFTPAY_BASE_URL=... SHIFTPAY_USER=... SHIFTPAY_PASSWORD=... \
node tools/incidents/raise-incident.mjs
```

Run it against the test instance, and close the incident it creates.

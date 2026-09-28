# Encryption review: pay data and payroll attachments

Scope: encryption at rest and in transit for the ShiftPay instances, the evidence storage, and
the payroll CSV attachments. Questions: does anything need its own encryption, and do pay values
reach logs or test evidence.

## Checks

| Check | Where | Status |
|---|---|---|
| Instance encryption at rest | hosting provider | to verify on each instance |
| TLS for every browser and API call | instance and portal | to verify |
| Evidence storage encryption | CI artifacts and the test evidence folder | to verify |
| Pay values in logs and test evidence | `tools/security/pay-scan.mjs` | automated, see below |

## Automated check

`tools/security/pay-scan.mjs` flags lines that look like a pay amount: a currency symbol or code
next to a number, or a number with two decimal places. It reports the file, the line and the kind,
never the value.

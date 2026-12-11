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

## Decisions (proposed, awaiting approval)

- **Pay fields.** No field-level encryption is added. The instance's encryption at rest and TLS
  cover the pay fields. Field-level encryption would break the reporting that reads the summary
  table. Revisit if a checklist item above fails.
- **Payroll CSV attachments.** Not encrypted separately. They sit on the instance, behind the same
  access controls and encryption at rest. Each export run's attachment is kept only as long as the
  retention setting allows.
- **Pay in logs and evidence.** Blocked by the pay-value scan in CI. Pay values are never
  written to test evidence; the scan is the check that proves it.

Approval: pending. These are proposals until the role owner signs them off.

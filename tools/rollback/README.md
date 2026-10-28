# Rollback after a failed post-deploy check

If the smoke test or the ATF stage fails after a deployment, `post-deploy-rollback.yml`
reinstalls the last known-good ShiftPay app version and tells the team. Target: under
15 minutes. The rollback job has a 15-minute timeout, and the script reports its
elapsed time and says so when it runs over.

## What is rolled back

The **app version** only: the scoped application's code (widgets, Script Includes,
table definitions) as published by that version.

## What is never rolled back

- **Customer data**: shift submissions, timesheets, approvals, summaries, entitlements.
- **Configuration**: system properties such as `x_1995110_shift_0.export_split_by`,
  `sp_instance` overrides, and the shift-type catalogue rows.

The install command must install an app version without any data or configuration
update set. Nothing in `tools/rollback/` reads or writes either.

## Setting the known-good version

`deploy/known-good.json` names the version to reinstall. Change it in a pull request
after a deployment passes both checks, so the rollback target is reviewed like the
release itself. While `version` is `null`, the rollback refuses to run and fails the job.

## Repository settings

| Name | Kind | Purpose |
|---|---|---|
| `SHIFTPAY_BASE_URL` | variable | Instance base URL for the smoke test |
| `SHIFTPAY_SMOKE_PATHS` | variable | Comma-separated portal paths. Default `/shiftpay` |
| `SHIFTPAY_ATF_FAST_CMD` | variable | Fast ATF suite run after a deploy. Unset skips ATF with a warning. The full suite runs nightly, see `atf-nightly.yml` |
| `SHIFTPAY_ROLLBACK_INSTALL` | variable | Install command for one app version, containing `{version}`. Instance-specific and not in this repo yet, so set it before the first real rollback |
| `NOTIFY_WEBHOOK_URL` | secret | Team channel webhook. Optional |

## Running locally

```
node tools/rollback/post-deploy-checks.mjs                 # needs SHIFTPAY_BASE_URL
node --test testing/unit/rollback.test.mjs
```

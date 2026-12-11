# ShiftPay DevOps handbook

This is the map of how ShiftPay gets built, checked, deployed, watched and recovered.
Everything named here is in this repository. Where a step runs on the ServiceNow
instance rather than in GitHub, the handbook says so.

## Overview

ShiftPay is a ServiceNow scoped application. Its source lives in this repo as widget
files, Script Includes and one-time scripts. GitHub Actions runs the checks, the
infrastructure pipeline and the scheduled jobs. The instance itself is changed by
deploying the source, not by building it.

## Workflows

| Workflow | Trigger | What it does |
|---|---|---|
| `house-rules.yml` | every push and pull request | Fails on `gs.log`, `gs.print` or a hard-coded sys_id in app source. |
| `python-package-conda.yml` | every push | Lint, test and dependency audit for the Python tooling, in parallel jobs. |
| `pipeline-infra.yml` | pull requests and pushes to `main` that touch `infra/pipeline/` | Plans the AWS stack on a PR. Applies it on `main`, after the environment's approval. |
| `post-deploy-rollback.yml` | manual, or called after a deploy | Smoke-checks a release, then rolls back to the last known-good version if the check fails. |
| `uptime.yml` | every 5 minutes | Checks the portal pages. After two failures in a row it raises a P2 incident. |
| `uptime-report.yml` | 08:00 UTC on the 1st of each month | Summarises the month's uptime runs. |
| `atf-nightly.yml` | 01:15 UTC daily | Runs the acceptance test pack against the test instance. |
| `dora.yml` | 07:00 UTC on the 1st of each month | Computes the monthly DORA delivery figures from the deploy, change and incident records. |
| `dr-drill.yml` | manual | Checks a restore drill against the before and after snapshots and the agreed recovery targets. |
| `hotfix.yml` | push to a `hotfix/**` branch | Runs the five mandatory hotfix gates, then merges the hotfix back to main when all pass. |
| `integrity-manifest.yml` | on a published release | Writes a SHA256SUMS manifest for the release package and attaches it to the release. |
| `onboard.yml` | manual | Prints the pilot onboarding plan for a customer config, as an artifact. |
| `tz-nightly.yml` | 02:30 UTC daily | Checks the calendar date, stored date and exported period across London, New York and Kolkata. |
| `a11y.yml` | every pull request | Runs the axe accessibility scan on the screens in `deploy/a11y` and fails on serious or critical findings. |
| `access-review.yml` | 09:00 UTC on the 1st of Jan, Apr, Jul and Oct | Builds the access review from the holder list and the role owners. |
| `admin-access-check.yml` | 07:00 UTC daily | Checks the admin access snapshot against the SSO and MFA policy. Fails on any finding. |
| `cost-summary.yml` | 07:00 UTC on the 1st of each month | Summarises cloud cost by the Project and Environment tags, and lists idle-runner suggestions. |
| `email-dns.yml` | 08:00 UTC every Monday | Checks the SPF, DKIM and DMARC records for the sending domain. |
| `export-faults.yml` | 01:45 UTC daily | Runs the export fault-injection tests against the reference export. |
| `holiday-import.yml` | 06:00 UTC on 2 January, or manual | Validates the holiday CSV, then imports it to test and then UAT, one at a time. |
| `install-validate.yml` | manual | Runs the post-install checks on an install snapshot. |
| `jobs-dashboard.yml` | 06:30 UTC daily | Builds the scheduled-jobs dashboard from the job inventory. |
| `ops-report.yml` | 08:00 UTC on the 3rd of each month | Builds the monthly operations report from the month facts. Counts and times only, never pay. |
| `pay-value-scan.yml` | every pull request and push | Scans evidence files for pay values and fails when one is found. |
| `release-rehearsal.yml` | manual | Rehearses install, config, smoke, ATF and an export dry run, and records the result for the go-live gate. |
| `sod.yml` | every pull request review | Fails a review that approves your own pull request (segregation of duties). |
| `visual.yml` | every pull request | Compares screenshots of the four screens with the baseline and fails on a difference. |
| `demo-reset.yml` | 02:00 UTC daily | Resets the demo instance to its baseline. Refuses to run on any instance that is not marked as demo. |

Every scheduled workflow also has `workflow_dispatch`, so it can be run by hand.

## Pipeline architecture

```mermaid
flowchart LR
  dev[Developer] -->|pull request| gh[GitHub]
  gh -->|PR: plan role, read only| plan[pipeline-infra plan]
  plan --> pr[Reviewed PR]
  pr -->|merge to main| approve{Environment approval<br/>pipeline-infra-prod}
  approve -->|approved| apply[pipeline-infra apply]
  apply -->|OIDC, main branch role| aws[(AWS: artifact bucket,<br/>state bucket, lock table)]
  gh -->|schedule| uptime[uptime, every 5 min]
  uptime -->|2 failures| inc[raise-incident P2]
  inc --> snow[(ServiceNow incident)]
  deploy[release] --> rb[post-deploy-rollback]
  rb -->|smoke check fails| restore[install known-good version]
  gh -->|nightly| atf[atf-nightly]
  gh -->|nightly| demo[demo-reset]
  demo --> demoinst[(Demo instance)]
```

**Why the infrastructure is split this way.** Pull request code is untrusted until it is
reviewed, so a PR can only assume the read-only plan role. Only a push to `main` can
assume the apply role, and only after an approver clears the environment. The apply
runs the saved plan file, so what is reviewed is what is applied.

## Credentials and settings

Nothing secret is in the repo. The workflows read these from GitHub:

| Name | Kind | Used by |
|---|---|---|
| `PIPELINE_PLAN_ROLE_ARN`, `PIPELINE_AWS_ROLE_ARN` | secret | `pipeline-infra.yml` |
| `TF_STATE_BUCKET`, `TF_LOCK_TABLE` | variable | `pipeline-infra.yml` |
| `SHIFTPAY_BASE_URL`, `SHIFTPAY_UPTIME_PAGES` | variable | `uptime.yml` |
| `SHIFTPAY_UPTIME_COOKIE`, `NOTIFY_WEBHOOK_URL` | secret | `uptime.yml` |
| `SHIFTPAY_INCIDENT_USER`, `SHIFTPAY_INCIDENT_PASSWORD` | secret | `uptime.yml` (incident step) |
| `SHIFTPAY_DEMO_BASE_URL`, `SHIFTPAY_DEMO_HOST` | variable | `demo-reset.yml` |
| `SHIFTPAY_DEMO_USER`, `SHIFTPAY_DEMO_PASSWORD` | secret | `demo-reset.yml` |

The AWS roles are assumed through OIDC. No long-lived AWS keys exist.

## Releases, rollback and incidents

**Rollback** (`post-deploy-rollback.yml`). After a deploy, the checks in
`tools/rollback/post-deploy-checks.mjs` run. If the smoke check fails, the job installs
the version recorded in `deploy/known-good.json`. It never touches data or configuration,
and the target recovery time is 15 minutes. See `tools/rollback/README.md`.

**Incidents** (`tools/incidents/`). Each alert kind has one fixed severity:

| Kind | Severity | Runbook |
|---|---|---|
| `export_failure` | P1 | `docs/runbooks/export-failure.md` |
| `portal_down` | P2 | `docs/runbooks/portal-down.md` |
| `performance_breach` | P3 | `docs/runbooks/performance-breach.md` |

A repeat alert adds a note to the open incident rather than creating a second one. Export
failures are raised on the instance, not from GitHub. See `tools/incidents/README.md`.

**Uptime** (`tools/uptime/`). A page counts as failing when it returns 400 or more, or
when its marker text is missing. Redirects are not followed, so a login redirect shows as
a failure rather than a pass.

## Quality gates

- **House rules** (`tools/lint/`). Blocks `gs.log`, `gs.print` and hard-coded sys_ids in
  app source. Enable the pre-commit hook once per clone with
  `git config core.hooksPath .githooks`. Exceptions go in `tools/lint/allowlist.json`,
  each with a reason.
- **Unit tests.** `node --test "testing/unit/*.test.mjs"`. Run them after any Script
  Include change. On `main` today, 15 tests fail: 13 with `ShiftPayMoney is not defined`
  and 2 on `cmn_schedule_span`. Do not add to that set.
- **Acceptance tests.** `testing/run-case.ps1`, described in `testing/README.md`.
- **Infrastructure.** `terraform fmt`, `validate` and `plan` run on every PR that touches
  `infra/pipeline/`.

## Working with the repo

- Branches are `feature/<TICKET>-dev`, cut from `development`.
- Commit messages start with the ticket: `SP-123 : short description`.
- Never push to a remote branch to delete it, and never delete remote branches.
- ServiceNow writes go through the `shiftpay-admin` profile only, with explicit approval.
- Table ACLs are deliberately not written: the proof of concept runs as `admin`. The
  widget-level guards are the real access control.

## Runbooks and reference

| Topic | Where |
|---|---|
| Payroll export failed | `docs/runbooks/export-failure.md` |
| Portal pages failing | `docs/runbooks/portal-down.md` |
| Performance threshold breached | `docs/runbooks/performance-breach.md` |
| Demo instance setup and nightly reset | `demo/README.md` |
| Rollback | `tools/rollback/README.md` |
| Incidents from alerts | `tools/incidents/README.md` |
| Uptime checks | `tools/uptime/README.md` |
| House rules and hook | `tools/lint/README.md` |
| Build stage timings | `tools/ci/README.md` |
| SIEM forwarding | `docs/siem-forwarding.md` |
| Admin settings, including the CO switch | `docs/admin-guide.md` |
| Infrastructure stack | `infra/pipeline/README.md` |

## Known gaps

- The export notifier's failure event is not yet routed to the incident script.
- No performance metric is collected, so `performance_breach` has no source.
- ESLint is configured (`eslint.config.mjs`) but not installed or run in CI.
- The Confluence copy of this handbook is not yet published. It needs approval before it
  goes outside the repo.

## Running things locally

| Task | Needs | Command |
|---|---|---|
| Unit tests for Script Includes and workflows' tools | Node 22 | `node --test "testing/unit/*.test.mjs"` |
| House rules, as CI runs them | Node 22 | `node tools/lint/check-staged.mjs --all` |
| Rollback and uptime tools | Node 22 | `node --test testing/unit/rollback.test.mjs` |
| Infrastructure format and validate | Terraform 1.9.8 | `terraform -chdir=infra/pipeline fmt -check -recursive` |
| Acceptance cases | PowerShell, Playwright, Python | `.\testing\run-case.ps1 TC-SP-003` |

Only the Node tests need nothing from the instance. The acceptance cases need the
instance and a signed-in account, and they write to the signed-in user's own calendar.

## When something fails

| Symptom | First check | Likely cause | Where to go next |
|---|---|---|---|
| `house-rules` fails on a PR | the file and line the output names | `gs.log`, `gs.print` or a sys_id was added | fix it, or add a reasoned allowlist entry |
| `pipeline-infra` plan fails with an access error | the plan role's trust condition | the PR is from a fork, or the repo name changed | `infra/pipeline/README.md` |
| `pipeline-infra` apply waits | the environment's reviewers | approval is pending | approve in the environment, not by re-running |
| Uptime run fails on one page | the page name in the run log | a 400+ status, a missing marker, or an expired session cookie | `docs/runbooks/portal-down.md` |
| Two uptime failures, no incident | `SHIFTPAY_INCIDENT_USER` secret | the incident account is missing or locked | `tools/incidents/README.md` |
| Rollback did not run after a failed check | the `checks` job result | the rollback job depends on `checks` and runs only on failure | `tools/rollback/README.md` |
| Demo reset refuses to run | the host and the demo flag | `SHIFTPAY_DEMO_HOST` does not match, or the flag is off | `demo/README.md` |

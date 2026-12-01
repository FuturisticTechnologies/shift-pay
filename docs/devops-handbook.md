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

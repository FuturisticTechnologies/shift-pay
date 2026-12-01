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

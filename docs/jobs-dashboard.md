# Scheduled-job dashboard

`deploy/jobs/inventory.json` lists every ShiftPay scheduled job with its owner, schedule
and limits. The dashboard shows, for each job, its last run, next run, duration and status.

## Statuses

| Status | Meaning |
|---|---|
| `ok` | Last run finished inside its limit and did not fail. |
| `failed` | Last run failed. |
| `overdue` | No run yet, or the next run is past its grace period. |
| `long_running` | A run took longer than `max_minutes`, or is still running past it. |
| `running` | A run is in progress inside its limit. |
| `disabled` | The job is switched off in the inventory. |

## Data

`runs.json` maps each job name to its latest run: `{ "startedAt", "finishedAt", "status" }`.
The GitHub-hosted jobs come from the Actions API. The ServiceNow jobs come from the
scheduled-job run log on the instance. That export is not built yet, so the scheduled
dashboard has no ServiceNow rows until it is.

## Keeping it honest

Add a job to `inventory.json` when you add the job. A job that is not in the inventory
does not appear on the dashboard, and that is the gap this page exists to close.

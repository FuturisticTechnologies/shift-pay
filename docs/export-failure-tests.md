# Export failure tests

The nightly **export-faults** job breaks the payroll export on purpose, one fault at a time:

| Fault | What breaks |
|---|---|
| `target_create_fails` | creating the payroll target |
| `zero_approved` | there are no approved timesheets |
| `timeout` | loading the approved timesheets times out |
| `attachment_write_fails` | writing the CSV attachment |

Each fault must produce:

1. the run fails;
2. one admin alert;
3. a failed run-log entry with the reason.

A re-run after a failure must give a clean result: one target, one attachment, no duplicate lines.

## What it covers today

The job runs a reference copy of the export contract (`tools/export-faults/reference-export.mjs`).
It proves the contract and the tests, not the real export. The real export runs on the instance,
and nothing here reaches it.

Status: the real export is not wired into these tests yet. Until it is, a pass means the contract
holds, not that the instance behaves the same way.

## Adding a fault

Add the name to `tools/export-faults/faults.mjs` and a case to `makeDeps` in `harness.mjs`. The
unit test and the nightly runner pick it up from the list.

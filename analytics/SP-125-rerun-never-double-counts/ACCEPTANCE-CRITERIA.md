# SP-125 — Re-running an export never double-counts: acceptance criteria (data analyst view)

Jira status: **Test**, assigned to QA (Geetha Nallamada) on 2026-11-24; snapshot 2026-12-03.
Parent: SP-108 (Payroll and HR export, To Do). Requirements: `BRD-ShiftPay.md` FR-X5 and AC-7.

Each criterion is tagged with its BRD reference, then with what the repo shows (`rerun_repo_check.py`),
what the aggregator simulation proves (`tests/rerun-simulation.test.mjs`), and what only the instance can
show. The QA scenarios from the ticket are mapped to these in `sample/qa-scenarios.csv`.

## Re-run behaviour (FR-X5, AC-7)

| ID | Criterion | Proof in this pack | Repo state |
|---|---|---|---|
| RR-1 | Re-running a month **replaces** the export file. | None in the repo. | **Export-file-absent.** No code writes or replaces an export file; the job is not in the repo. Instance only. |
| RR-2 | Re-running a month replaces its log entry instead of adding one. | None; the log table is named but never created. | **Table not created.** `x_1995110_shift_0_export_run` appears only in the notifier install script. SP-126 is To Do. Instance only. |
| RR-3 | The summary is recomputed, not incremented: a re-run adds no rows. | Simulation: two runs and five runs give identical rows. | **Delete-then-insert** present in `ShiftPayAggregator.js`. |
| RR-4 | A removed or changed day leaves no stale row. | Simulation: a removed day leaves no oncall row; a changed day counts once, under its new type. | Covered by the delete-then-insert path. |
| RR-5 | Another user's rows are untouched by a re-run. | Simulation: a re-run for one user leaves the other's rows identical. | Covered by the `u_user` filter in `_periodRows`. |

## Amounts (FR-X5, BR-X6)

| ID | Criterion | Proof in this pack | Repo state |
|---|---|---|---|
| AM-1 | Amounts are count × the rate snapshot, on the summary row. | Simulation: 5 × 500 = 2500 and 2 × 1500 = 3000 for August. | Matches. |
| AM-2 | The export sums **month** rows only. Summing every period row counts August twice. | Simulation: all rows total 11000 against 5500 for month rows. | The filter is in the SP-108 validator (`period_type = month`), not in this branch. |
| AM-3 | Clipped week rows for a month add up to the month total. | Simulation: August week rows total 5500. | Matches. |
| AM-4 | A re-run after a catalogue rate change keeps the exported amount. | **Known gap, todo.** Simulation shows the aggregator reprices a past month at today's rate. | **Open question.** By design (`aggregator.test.mjs`: "a rate change is snapshotted on the next recompute"). SP-125 says the opposite. |

## Ticket evidence

| ID | Observation | Why it matters |
|---|---|---|
| EV-1 | In **Test** since 2026-11-24 with seven scenarios assigned. No QA result is recorded on the ticket. | Nothing in Jira shows that scenarios 1 to 7 were run. |
| EV-2 | A GitHub branch is linked (last updated 2026-11-30). No pull request is recorded. | The code's review status is unknown. |
| EV-3 | The branch the ticket links is `feature/sp-125-Re-running-an-export`, with a lowercase `sp`. The name requested for this pack was `feature/SP-125-Re-running-an-export-never-double-counts`, which does not exist. | Name the branch consistently so the link resolves. |

## QA scenarios from the ticket

| # | Scenario | Status | Where it is checked |
|---|---|---|---|
| 1 | Run the export; correct pay lines | Instance only | SP-108 validator on the real file |
| 2 | Re-run replaces the file | Partly automated | RR-3 (summary); file on instance |
| 3 | Log entry replaced, not added | Instance only | SP-126 (table not created) |
| 4 | Amounts match the snapshot | Automated | AM-1 |
| 5 | Month filter, no duplication | Automated | AM-2 |
| 6 | Clipped weeks not double-counted | Automated | AM-3 |
| 7 | Consistent after several re-runs | Automated | RR-3 |
| 8 | Rate change keeps exported amount | Open question | AM-4 |

## Open questions

1. Does a re-run of an **exported** month reprice it? AM-4 says no, the aggregator says yes. Decide, and if
   "no", the recompute needs to read the existing snapshot for exported months rather than the catalogue.
2. Which QA results cover scenarios 1 and 3? Ask Geetha for the run date, the month and the log row count.
3. Is there a pull request for the linked branch, and has it been reviewed?

## What this pack does not prove

- It does not run the export or replace a file. Those are instance behaviours, and the job is not in the repo.
- It does not prove the log entry. SP-126 must exist first.
- The simulation runs the real aggregator on a seeded fake table. It shows the summary is idempotent, not
  that the instance's tables behave the same way.

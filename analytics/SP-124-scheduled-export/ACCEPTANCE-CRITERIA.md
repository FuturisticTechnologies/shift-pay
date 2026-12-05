# SP-124 — Scheduled export on the configured working day: acceptance criteria (data analyst view)

Jira status: **Done**, resolved 2026-12-01, approved by Yadagiri Jupally on the QA result (snapshot 2026-12-03).
Parent: SP-108 (Payroll and HR export, To Do). Requirements: `BRD-ShiftPay.md` FR-X1, BR-X7, BR-X8.

Each criterion is tagged with its BRD reference, then what the **repo** shows (`repo_readiness.py`) and
what the **calculator** proves (`nth_working_day.py`, `tests/`). Where only the instance can answer, the
row says so and names the check to run there.

## Working-day rule (BR-X8)

| ID | Criterion | Proof in this pack | Repo state |
|---|---|---|---|
| WD-1 | A working day is Monday to Friday, excluding holidays. | Calculator; `is_working_day` tests. | Calculator matches. The **calendar helper excludes weekends only** (`nthWorkingDayKey`). |
| WD-2 | The run date is the Nth working day of the month after the period; default N = 3. | `expected-run-dates.csv` (7 hand-computed rows); default-N test. | No server-side function exists to produce that date. |
| WD-3 | A holiday on or before the candidate day moves the run to the next working day. | Rows 2 and 4 of `expected-run-dates.csv`. | Holidays come from `x_shiftpay.holiday_schedule`. TC-SP-030 records that property missing on the instance, so **no holiday is excluded there**. Verify on the instance. |
| WD-4 | A month starting on a weekend still counts from the first working day. | Rows 5 and 6 (1 Mar 2026 Sunday; 1 Aug 2026 Saturday). | Not in the repo. |
| WD-5 | A month with fewer working days than N is an error, not a guess. | `test_n_beyond_the_month_raises…`. | Not in the repo. |

## Export trigger (FR-X1, BR-X7)

| ID | Criterion | Repo state |
|---|---|---|
| EX-1 | A scheduled job runs on the WD-2 date. | **Not in the repo.** CLAUDE.md says the export job is not in the repo yet. Done cannot be verified from code. |
| EX-2 | The run exports the **prior** month's period (BR-X7). | Calculator guarantees the run falls in the month after the period (`test_run_always_falls_in_the_month…`). The job itself is not in the repo. |
| EX-3 | The export contains only approved timesheets. | Belongs to SP-108 (AC-5) and is checked by `analytics/SP-108-payroll-hr-export/validate_export.py`, not here. |

## Evidence on the ticket

| ID | Observation | Why it matters |
|---|---|---|
| EV-1 | Development panel shows **1 OPEN pull request** and **1 failed build**, last updated 2026-11-26, while the ticket is Done. | Either the PR was never merged or the build was not fixed. Confirm in GitHub before treating the code as shipped. |
| EV-2 | QA comment (2026-11-24) says "no defects", but quotes **no test IDs, dataset, run date or instance record**. | A pass with no evidence cannot be re-checked. Ask QA for the run record. |
| EV-3 | Ticket cites **SP-60** as the fix for the holiday / working-day count. SP-60 is *Repeatable deployment path for widgets and script includes*. | The holiday fix is not referenced by any ticket that matches it. `repo_readiness.py` reports the mismatch. |
| EV-4 | Ticket depends on **SP-86** for the file. SP-86 is *Reconcile report totals against the widget for August*. | The file is not produced in this repo; SP-86's own pack covers reconciliation. |
| EV-5 | Approval comment says "moving the ticket to Done" on the QA result alone. | Done came before any code or run record was attached. |

## Open questions

1. Where does the scheduled job live: an instance `sysauto` record that was never exported to the repo, or
   not built yet? Give the record's sys_id so its schedule can be read on the instance.
2. Is `x_shiftpay.holiday_schedule` set on the instance now? Run `gs.getProperty('x_shiftpay.holiday_schedule')`
   in a Fix Script. If empty, WD-3 fails in production and the Done status is wrong.
3. Which open PR and failed build are EV-1 about?
4. What did QA run for EV-2? Ask for the date, the month exported and the file's row count.

## What this pack does not prove

- It does not confirm the job ran. Only the instance's run log (SP-126) can.
- It does not confirm the holiday schedule is populated. It cannot read the instance.
- It does not confirm the file contents. That is SP-108's validator, run on the real file.

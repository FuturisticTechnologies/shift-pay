# SP-108 — Payroll and HR export: acceptance criteria (data analyst view)

Epic status in Jira: **To Do** (snapshot 2026-12-03). Source of truth for the requirements is
`BRD-ShiftPay.md` §9 (export), §11 (timesheet lifecycle), §12 (run log), §16 (acceptance criteria).
Each criterion below is tagged with its BRD reference and the child ticket that carries it, then with
what the repo shows today, as measured by `epic_check.py`.

Legend — **Met**: verified by a test in this pack. **Partial**: some code exists, the criterion is not met.
**Not built**: no code in the repo. **Out of scope**: the BRD excludes it.

## Export job and file

| ID | Criterion (Given / When / Then, condensed) | Ticket | Repo state |
|---|---|---|---|
| AC-5 | Given a month, when the export runs, then only timesheets with status *approved* are included. | SP-125, FR-X2, BR-X4 | Not built. The validator enforces it (`unapproved-included`). |
| AC-6 | Given the configured working day (default 3rd), when the job runs, then a CSV of that month is attached to the RITM or HR Case. | SP-124 (Done), FR-X1, FR-X3, FR-X4 | Not built. SP-124 is Done in Jira but no job exists in the repo. |
| AC-7 | Given a month already exported, when the export is re-run, then the output has the same lines with no double-count. | SP-125 (Test), FR-X5 | Not built. The validator checks the rerun (`rerun-differs`) and the double-count (`duplicate-line`, `line-mismatch`). |
| AC-8 | Given any run, then an audit row exists: target month, count, value, record reference, status. | SP-126, FR-X6, §12 | Partial. The notifier names the run table `x_1995110_shift_0_export_run`; the table is not created in the repo. |
| AC-9 | Given the app, when it is packaged, then it is a scoped app and store-certification ready. | BRD §16 | Not verified by this pack. Needs a store-certification review. |

## Minimum file contents (BRD §9.4)

| Criterion | Ticket | Repo state |
|---|---|---|
| The CSV has the eleven columns: Employee name, Employee ID, Manager, Period, Shift type, Days worked, Rate, Currency, Shift subtotal, Total monthly pay, Approval date. | FR-X3 | Checked by `validate_export.py` (`missing-column`). No producer yet. |
| Total monthly pay equals the sum of that employee's shift subtotals, in one currency. | BR-X6a, PC-2 | Checked (`total-mismatch`, `mixed-currency-total`). |
| Each line matches the summary month snapshot: days, rate, subtotal, currency. Week rows are never used. | SP-125, FR-X5 | Checked (`line-mismatch`); week rows ignored by design. |
| Headers, delimiter and encoding are configurable without code. | SP-130, FR-X9 | Not built. |
| Optional split by manager or cost centre (one consolidated file is the default). | SP-131, BR-X9, DD-8 | Not built. Ticket is Test in Jira, with no code in the repo. |

## Notifications and status

| ID | Criterion | Ticket | Repo state |
|---|---|---|---|
| NF-5 | On a successful run, the *export.completed* notification is raised with the file and the total. | SP-128 (Done) | Partial. `ShiftPayExportNotifier` and its install script exist; nothing calls `report()`. |
| NF-6 | On failure, *export.exception* is raised with the reason. | SP-128 (Done) | Partial, as NF-5. |
| FR-X8 | Unapproved timesheets are listed in the run log and the admin notice. | SP-126 | Partial. The notifier writes `excluded_list`; no job produces it. |
| §11 | Timesheet status becomes *Exported* when a run includes it. | SP-127 | Not built. The notifier reads *exported*; nothing writes it. |

## Roles and delegation

| ID | Criterion | Ticket | Repo state |
|---|---|---|---|
| NFR-1 | The Payroll and HR role sees only the exported file, not the timesheets. | SP-129 | Not built. No role or ACL in the repo. |
| FR-M15 | While a manager is absent, a delegate may approve for them. | SP-116 | Not built. The manager widget checks only the configured manager field. |

## Out of scope

| ID | Criterion | Ticket | Repo state |
|---|---|---|---|
| BRD §5.2 | Direct integration with a payroll system. | SP-133 | Out of scope. The check reports if payroll API code appears. |

## Ticket references that are wrong

The epic and its children cite tickets that do not match their subject. These should be corrected in
Jira before the pack is used to plan the work. `epic_check.py` reports each one.

| Cited by | Cites | Claimed as | Actual ticket |
|---|---|---|---|
| SP-129 | SP-82 | ACLs | SP-82 is *Half-day and partial shift support* |
| SP-124 | SP-60 | working-day count fix | SP-60 is *Repeatable deployment path for widgets and script includes* |
| SP-86 (closing comment) | SP-46 | period-filter guard | SP-46 is *Rebuild runbook for the report* |
| SP-108 (description) | SP-116 | attachment | SP-116 is *Delegate approval authority during absence* |

## Open questions for the business

1. SP-124 is Done, but no job exists in the repo. Was it closed against a job that lives in the instance
   and was never committed, or was it closed in error?
2. Which role owns the export run: the scheduled system job, or a named payroll user who triggers it?
3. Is the 3rd working day a fixed rule, or an option per month (BR-X8 says configurable)?

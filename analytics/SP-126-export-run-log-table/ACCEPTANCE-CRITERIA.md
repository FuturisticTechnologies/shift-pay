# SP-126 — Export run log table: acceptance criteria (data analyst view)

Jira status: **To Do**, no comments, no development link (snapshot 2026-12-04). Parent: SP-108 (Payroll and
HR export, To Do). Requirements: `BRD-ShiftPay.md` FR-X6, FR-X8, section 12 (data), and section 16 AC-8
(audit). The ticket asks for a new table "created without the u_ prefix on its columns".

Each criterion is tagged with its BRD reference, then with what the **proposed table** defines
(`sample/run-log-table.json`), what the **code** already writes and probes (`run_log_schema.py`), and what
the **run record contract** rejects (`tests/test_run_log.py`).

## The table (FR-X6, FR-X8, section 12)

| ID | Criterion | Proposed table | Code today |
|---|---|---|---|
| LG-1 | Each run records the **target month**. | `target_month`, the unique key. | **Not written.** The notifier writes `period_label` ("August 2026"), a label, not a key. |
| LG-2 | Each run records the **number of timesheets**. | `timesheet_count` | **Not written.** |
| LG-3 | Each run records the **total value**, one amount per currency. | `total_value`, a per-currency list (BR-X6a). | **Not written.** |
| LG-4 | Each run records **the record the CSV was attached to**. | `target_record` | Written. |
| LG-5 | Each run records **success or failure**. | `status`, the notifier's five outcomes. | **Not written.** The outcome decides which event fires, but is never stored on the row. |
| LG-6 | Each run lists the **timesheets left out** (FR-X8) and how many. | `excluded_list`, `excluded_count` | Written. |
| LG-7 | The period appears in the completed and exception notices (NF-5, NF-6). | `period_label`, `exception_summary`, `exception_detail` | Written. |
| LG-8 | **Audit**: when a run started and finished (AC-8, analyst reading). | `started_on`, `finished_on` | **Not written.** Analyst addition; not stated in the BRD. |
| LG-9 | A re-run **replaces** the month's row rather than adding one (SP-125). | Key on `target_month`. | Not built. Checked by the duplicate-month rule. |
| LG-10 | No column carries the `u_` prefix. | Checked: none. | Not applicable. |

## The installer

| ID | Criterion | Repo state |
|---|---|---|
| IN-1 | The installer confirms the table exists before it registers the notifications. | Yes (`install-export-notifications.js`). |
| IN-2 | The installer confirms every field the run needs is present. | **Partly.** It probes the six fields the notifier writes. It does not probe the five LG fields above, so a table without `total_value` installs with no warning. |

## Rules the run record must follow

The checker enforces these on any run record (sample: three runs, one failed, one completed, one completed with
exclusions):

- status is one of the notifier's outcomes;
- a success has an attached record and at least one timesheet;
- `excluded_count` equals the lines in `excluded_list`; `0` means `'None'`;
- an unknown exclusion count is labelled as unknown, and cannot be recorded as plain `completed`;
- `total_value` lists each currency once, with a numeric amount and a named currency (no assumed currency, PC-2);
- one row per month;
- a failed run may leave its count blank; every other status must give one.

## Ticket evidence

| ID | Observation | Why it matters |
|---|---|---|
| EV-1 | To Do since creation (2026-11-01). No comments, no branch, no pull request. | No work is recorded against the ticket. |
| EV-2 | The branch `feature/SP-126-Export-run-log-table` is checked out locally. | The branch name matches the ticket title; nothing is pushed. |
| EV-3 | SP-125 (rerun replaces the log entry) is in Test and depends on this table, which does not exist. | SP-125's "log entry replaced" cannot pass until this table is created. |

## Open questions

1. Who creates the table: the installer, or an admin by hand? The installer only checks, it does not create.
2. Should `status` be written by the notifier (adding it to `RUN_FIELDS`), or by the job that owns the run?
   The notifier already knows the outcome, so it is the natural writer.
3. Is `target_month` the unique key, or does the business want one row per attempt (with a history)? The
   pack assumes one row per month, which is what SP-125's "replaces its log entry" implies.
4. Are `started_on` and `finished_on` wanted? They are not in the BRD's section 12 list. They are recommended
   under AC-8 (audit), but the decision is the business's.

## What this pack does not prove

- It does not create the table or write a run. The table is not in the repo, and the job is not either.
- It does not check the instance's dictionary. A `sys_dictionary` read on the instance would confirm the column
  names and types; that is the next step once the table exists.

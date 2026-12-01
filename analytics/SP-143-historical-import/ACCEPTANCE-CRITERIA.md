# SP-143 — Acceptance criteria (data analyst view)

**Ticket:** SP-143 *Import historical months at go-live* (Jira status Done, resolved 2026-12-03, labels `future`, `role-admin`, parent SP-109).
**Branch:** `feature/SP-143-Import-historical-months-at-go-live` (checked out; contains no SP-143 commit ahead of `main`).
**Sources:** ticket description; comments of 24 Nov – 3 Dec (snapshot in `sample/jira-SP-143.json`); `BRD-ShiftPay.md` §5.2; `Script Includes/ShiftPayAggregator.js`.

Status key: **Met** = evidence in repo, pack test passes · **Not met** = repo contradicts the criterion · **Blocked** = cannot be met until a decision is taken · **Not evidenced** = claimed, no evidence found.

| ID | Criterion (from the ticket) | Source | Status | Evidence |
|---|---|---|---|---|
| AC-1 | Back-loading is out of scope for this release; it is a future enhancement under BRD 5.2 unless a change request is raised. | Description; comments 24 Nov, 27 Nov | **Blocked** | `import_readiness.py` quotes BRD line. Open question: future enhancement or change request. |
| AC-2 | History is written only through `ShiftPayAggregator` (replay), never by direct inserts into the summary table. | Comment 30 Nov §1; description | **Not met** | No import code exists. `check_import_code`, `check_write_path`. |
| AC-3 | Months replay **oldest first**; a month earlier than one already loaded is refused. | Comment 1 Dec §1 | **Met** (rule in pack) / **Not met** in repo | `historical_contract.HistoricalStore.load` raises `OutOfOrder`; `test_out_of_order_month_refused`. No such guard in the repo. |
| AC-4 | Safe to run twice: re-loading a month **replaces** its rows, never adds. | Comment 1 Dec §1 | **Met** (rule in pack) | `test_reload_of_same_month_replaces_never_adds`. |
| AC-5 | Imported rows are tagged `source = historical_import` with the import date. | Comment 1 Dec §1 | **Not met** | `price_rows` tags; no tag in repo (`source-tag-absent`). |
| AC-6 | Each row is priced at the rate in force on its **shift date** (not one rate for the month). Rate source is agreed and traceable. | Comments 30 Nov §2, 1 Dec §2 | **Met** (rule in pack) / **Blocked** (customer sign-off) | `rate_for` is inclusive of `effective_from`; `test_rate_is_taken_on_shift_date_not_month_start`. Customer rate-history sign-off is open. |
| AC-7 | Once imported, a month's rates are **locked**; a later rate change cannot restate it. | Comment 1 Dec §2 | **Not met** in repo | `ShiftPayAggregator._writeSummary` reads the live catalogue first (`rateMap[shiftId] || previous[shiftId]`), so a recompute reprices (`rate-lock-absent`). The pack's store copies amounts (`test_loaded_month_is_not_restated_by_later_rate_change`), which is the rule, not the app behaviour. This is the same defect as SP-125. |
| AC-8 | Pre-load checks: employee IDs match master data; no duplicate shifts; dates fall inside the month; no missing rates. Any failure refuses the load. | Comment 1 Dec §3 | **Met** (rule in pack) | `validate_rows` categories `unknown-employee`, `duplicate-shift`, `date-outside-month`, `no-rate`, `bad-date`, `month-format`. |
| AC-9 | Reconciliation at **month, employee and cost-centre** level on gross pay, total hours and headcount, against a tolerance agreed up front. | Comment 1 Dec §3 | **Met** (rule in pack) / **Blocked** (tolerance) / **Not met** in repo | `reconcile` covers all three levels plus headcount. Tolerance is a **placeholder** (pay ±0.5 currency unit, hours exact) until agreed. No reconciliation tool in the repo (`reconciliation-month-only`). |
| AC-10 | Differences beyond tolerance are documented and signed off by the customer before go-live. | Comment 1 Dec §3 | **Not evidenced** | No sign-off record on the ticket. |
| AC-11 | Done means built and tested. | Status; comments 3 Dec | **Not met** | Status Done, but no import code on the branch (`done-without-code`). The 3 Dec comment says "pushed to the feature branch"; the branch has no SP-143 commit (`branch-has-no-sp143-commit`). Jira's Development panel is stale (last branch update 23 Nov) and cannot confirm the push. The test evidence `SP-143 Test Execution.xlsx` is attached but was **not read** by this pack. |
| AC-12 | Power BI reports show historical months, tagged so back-loaded data is distinguishable from live. | Comment 3 Dec | **Not evidenced** | No Power BI or Reporting file mentions historical months (`historical-report-absent`). |

## What "ready" would need (for the team, not this pack)

1. A decision on AC-1: stays future, or a change request (open question 3).
2. The import code, written through `ShiftPayAggregator.recompute`, tagged `historical_import`, replaying oldest first.
3. AC-7 resolved in the aggregator, or the history stored as locked rows the recompute cannot overwrite. This shares the fix with SP-125.
4. A tolerance and a customer-signed rate history (AC-6, AC-9, AC-10).
5. The test evidence read and matched to these criteria, and the Done status re-opened if the code is not on the branch.

## Decisions taken in this pack (change them if the team disagrees)

- Pay tolerance is a fixed 0.5 currency unit; the ticket suggested ±0.5% or a fixed amount. Placeholder only.
- Sample currency is INR, as an example. Real currency comes from the rate table (PC-2).
- Money is `Decimal`, never float.
- The checker reads the repo and does not decide the ticket; it prints what it found.

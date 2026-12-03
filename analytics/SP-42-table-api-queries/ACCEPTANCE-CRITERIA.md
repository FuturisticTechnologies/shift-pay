# SP-42 — Table API queries and refresh notes: acceptance criteria

Jira SP-42, subtask of SP-41 (Power BI model over the Table API, Done). Label `reporting`.
Status in Jira: **Done**.

Ticket description: *"One query per table with only the columns the report uses, so a schema
change surfaces as a named missing column rather than a blank visual."*
Comment: *"Each query selects only the columns the report actually uses, so a schema change
surfaces as a named missing column instead of a silently empty visual."*

Subject: `Power BI/ShiftPay-Reports.pbit` (the model template, read directly) and
`Power BI/README.md` (the rebuild runbook and its query table and refresh notes). The checker
does not contact an instance and does not open Power BI Desktop.

## Acceptance criteria

| ID | Criterion | Proven by | Result on the shipped template |
|----|-----------|-----------|--------------------------------|
| AC-1 | One fetch query per table. | `duplicate-query` | **Pass** (6 queries, 6 tables) |
| AC-2 | Each query selects only the columns the report uses. The key `sys_id` is exempt. | `unused-field` | **Fail**: 19 fetched fields are used by no measure, relationship, sort or visual |
| AC-3 | Every column the report uses is fetched by its query, so a missing column is named at refresh. | `used-not-fetched` | **Pass** |
| AC-4 | Every visual reads its columns from the table it is built on. | `visual-source-mismatch` | **Fail**: 3 visuals label a column from a table their query does not read |
| AC-5 | The README query table matches the template: same table, same field list, same order. | `readme-*-mismatch`, `readme-missing-query`, `template-missing-query` | **Pass** (the one difference, `Corrections`, is declared) |
| AC-6 | The shared `fnNow` keeps its load-bearing parts: RelativePath request, pagination, page size, reference-link suppression, empty-to-null step, empty-table branch. | `fnnow-guard-missing`, `fnnow-missing` | **Pass** |
| AC-7 | Refresh notes are true: every "N queries" claim matches the set it describes. | `refresh-note-count` | **Fail**: the "Fastest rebuild" section says the template has *seven* queries; it has six |
| AC-8 | Every source table sits under the scope prefix `x_1995110_shift_0_`, except `sys_user`. | `table-name` | **Pass** |
| AC-9 | A query the template leaves out is declared in the README, not silently missing. | `template-missing-query` | **Pass** (`Corrections`, declared) |

## Open findings

1. **The ticket is Done but the template does not meet it.** AC-2, AC-4 and AC-7 fail on the
   file in the repo. A Done status here does not match the artefact.
2. **AC-2, unused fields (19).** `FactDays.number`, `FactDays.u_comment`, `FactPay.u_year`,
   `FactPay.u_month`, `FactPay.u_currency`, `DimShiftType.description`, `DimShiftType.currency`,
   `DimShiftType.active`, `DimShiftType.allow_weekday`, `DimShiftType.day_category`,
   `Timesheets.status`, `Timesheets.approver`, `Timesheets.manager_comment`,
   `Entitlements.u_oc_entry`, `Entitlements.u_co_entry`, `DimUser.user_name`, `DimUser.email`,
   `DimUser.manager`, `DimUser.active`. Each one costs a refresh read and is one more column that
   can go missing. Either drop the field or add the visual that uses it. The checker cannot tell
   which, so that is a decision for the report author.
3. **AC-4, three visuals read from the wrong table.** A clustered column chart on `FactPay` labels
   its axis `DimShiftType.name`. Two charts on `Timesheets` and `FactPay` label `DimUser.name`.
   Neither query fetches a `name` column, so those axes would be blank. This is the failure mode
   the ticket exists to prevent, and it is not surfaced as an error. The fix is to rebuild the
   visuals on the table their label names, or to add the relationship they need.
4. **AC-7, "seven queries" in the rebuild section.** The template has six. The README table has
   seven because `Corrections` is omitted on purpose. The rebuild section must say six, or say
   six plus the omitted one. The rest of the README ("Re-runs all seven queries", the .pbix
   description) describes the full model and is correct.

## How to verify

```
python -m pytest tests/test_query_check.py
python analytics/SP-42-table-api-queries/query_check.py --csv usage.csv --json
```

Exit codes: 0 clean, 1 findings, 2 unreadable input. The shipped template exits 1 on purpose,
for findings 1 to 4.

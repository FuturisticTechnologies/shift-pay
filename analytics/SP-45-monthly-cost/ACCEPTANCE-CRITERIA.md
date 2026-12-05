# SP-45: Monthly cost by shift type and by manager. Acceptance criteria

Jira SP-45, Task under SP-4 (Power BI reporting layer, Epic, Done). Label `reporting`.
Status in Jira: **Done**.

Ticket description: *"Two report pages plus a drill-through to the day-level detail for one employee month."*
Comment: *"Includes a drill-through to the day-level detail for a single employee month."*

Subject: `Power BI/ShiftPay-Reports.pbit` (the template, read directly), `Power BI/README.md` §4 and §6,
and three exports: month cost rows, the user directory, and the day detail. Nothing here contacts an
instance or opens Power BI Desktop.

## What the ticket asks for, and what exists

| Piece | Where it is specified | In the template |
|-------|----------------------|-----------------|
| Monthly cost by shift type | README §6 "Pay by month" (matrix, rows month, columns `DimShiftType[name]`, value `Total Pay`) | **No.** The five README §6 pages were never built into the template. |
| Monthly cost by manager | **Nowhere.** README §6 "Team cost" groups by person. README §4 defers "filtering by manager" as a later nice-to-have. | **No.** |
| Drill-through to one employee month | **Nowhere.** | **No.** |

## Scope decision

The ticket names two pages and a drill-through. The checker treats the page names
`Monthly cost by shift type`, `Monthly cost by manager` and `Employee month detail` as the contract. If the
pages are built under other names, change the three constants at the top of `cost_check.py` and this table.

## Acceptance criteria

| ID | Criterion | Proven by | Result on the shipped template |
|----|-----------|-----------|--------------------------------|
| AC-1 | A "Monthly cost by shift type" page exists. | `page-missing` | **Fail**: no such page |
| AC-2 | A "Monthly cost by manager" page exists. | `page-missing` | **Fail**: no such page |
| AC-3 | An "Employee month detail" page exists, and is set up as a drill-through target. | `page-missing`, `not-a-drillthrough` | **Fail**: no such page |
| AC-4 | A person's cost can be grouped by their manager through an active relationship, not an inactive one. | `manager-not-modelled` | **Fail**: `DimUser[manager]` is fetched and used by nothing |
| AC-5 | Cost by shift type partitions the month total: the shift types sum to the total for every month and currency. No row is dropped. | `shift-total-mismatch` | **Pass** on the clean sample; the bad sample has a blank shift type, shown as `(Blank)`, not lost |
| AC-6 | Cost by manager partitions the month total. Someone with no manager goes to **Unassigned**, someone missing from the directory to **Unknown user**, and a manager missing from the directory to **Unknown manager**. None is dropped. | `manager-total-mismatch`, `user-not-in-directory`, `manager-not-in-directory` | **Pass** on the clean sample; the bad sample flags each case |
| AC-7 | The day detail for an employee month agrees with the month count for each shift: the number of day rows equals the month's `u_count`. | `day-count-mismatch`, `days-without-summary`, `summary-without-days` | **Pass** on the clean sample; the bad sample flags each case |
| AC-8 | Only month rows feed the cost pages (the SP-44 rule). | `non-month-row` | **Pass** on the clean sample; the bad sample has a week row, which is flagged |
| AC-9 | The directory is well-formed: no duplicate, no self-managed person. | `directory-duplicate`, `self-managed` | **Pass** on the clean sample; the bad sample flags a self-managed person |
| AC-10 | Every date in the day detail is a real `YYYY-MM-DD` date. | `bad-date` | **Pass** on the clean sample; the bad sample flags one |
| AC-11 | Money on the pages comes from measures, never from a raw column, and from the snapshot only. | *Not testable yet: there are no pages to inspect.* | **Pending** |

## Clean-sample result

`sample/report-good.txt`, August 2026, INR: total **50,000** over five month rows.

- By shift type: UK 38,000; OC 6,000; L 6,000. These sum to 50,000.
- By manager: Leela Rao 36,000 (Asha Menon and Ravi Kumar); Unassigned 14,000 (Meera Iyer, and Leela Rao herself
  because she has no manager). These sum to 50,000.
- Day detail matches the month counts for every person and shift (UK 20 days for Asha, 10 for Ravi, 8 for
  Leela; OC 4 for Asha; L 5 for Meera).

The clean sample exits 1 for one reason only: the template has none of the three pages (AC-1 to AC-4).

## Open findings

1. **The ticket is Done and none of its three pieces exist in the template.** The by-manager page and the
   drill-through are not specified in any doc, so there is nothing to build against except this ticket. The
   shift-type page is specified only as the README §6 "Pay by month" page, which was never built. Treat
   SP-45 as not delivered until the pages exist.
2. **Manager is not modelled (AC-4).** `DimUser[manager]` is fetched and unused; SP-42 reported the same
   thing. A manager table `DimManager` (a second copy of `DimUser`, reached through
   `DimUser[manager] → DimManager[sys_id]`) gives an active, unambiguous path with no inactive relationship.
   That is a build choice for you to confirm.
3. **Which manager owns a month's cost is a decision the data cannot make.** The model holds only the
   current `sys_user.manager`. If someone moves team, their past months re-attribute to the new manager
   the next time the report loads. The approval queue handles this the other way (decisions stay with the
   approver, per CLAUDE.md), so the cost page should either label itself "by current manager", or store
   the manager as of each month in the summary. Pick one before the page is trusted.
4. **A large share can be Unassigned.** On the clean sample 14,000 of 50,000 (28%) is Unassigned, because
   the top of the reporting line has no manager and the managers themselves appear as their own cost. The
   page will show that share prominently, which is the point, but a manager reading it should know why it is
   there.
5. **The branch has diverged from `main`.** It has 37 commits `main` lacks and 59 of its own; the diff
   against `main` is 23 files. Bring it up to date before raising a PR, or the PR will show unrelated changes.
   The branch you named, `feature/SP-45-Monthly-cost-by-shift-type-and-by-manager`, does not exist; the
   checked-out branch is `feature/SP-45-cost-by-shift-type`.

## How to verify

```
python -m pytest tests/test_cost_check.py
python analytics/SP-45-monthly-cost/cost_check.py
python analytics/SP-45-monthly-cost/cost_check.py --cost <cost.csv> --directory <directory.csv> --days <days.csv>
```

Exit codes: 0 clean, 1 findings, 2 unreadable input. The shipped template exits 1 on purpose (AC-1 to AC-4).
The clean sample exits 1 for the same reason and shows no reconciliation findings.

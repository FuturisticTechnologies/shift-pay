# SP-45 analyst pack: monthly cost by shift type and by manager

Checks the two cost report pages and the employee-month drill-through the ticket asks for, and the
numbers they must agree on. The criteria, the decisions and the open findings are in
[ACCEPTANCE-CRITERIA.md](ACCEPTANCE-CRITERIA.md).

The ticket is Done, but the template has none of the three pieces yet. This pack checks the template
for them, and checks the data logic they will rely on, so the pages can be built against it.

## Files

| Path | What it is |
|------|------------|
| `ACCEPTANCE-CRITERIA.md` | AC-1 to AC-11, the result on the template, the clean sample, and five open findings |
| `cost_check.py` | Stdlib checker: the template's pages and manager model, and the reconciliation of three exports |
| `sample/month-cost-sample.csv` | Clean month cost rows, August 2026, INR: five people, three shift types |
| `sample/directory-sample.csv` | Clean user directory: `sys_id, name, manager` |
| `sample/days-sample.csv` | Clean day detail: one row per day worked. Its counts match the month rows exactly. |
| `sample/month-cost-bad-sample.csv` | Broken cost rows: an unknown user, a blank shift type, a week row |
| `sample/directory-bad-sample.csv` | Broken directory: a manager missing from the directory, a self-managed person |
| `sample/days-bad-sample.csv` | Broken day detail: one day short, days with no month row, a malformed date |
| `sample/report-good.txt` | The checker's output on the clean sample |
| `sample/report-bad.txt` | The checker's output on the broken sample |
| `../../tests/test_cost_check.py` | 22 pytest tests: the template rules, the clean sample's totals, each broken state, and exit codes |

## Run it

```
python -m pytest tests/test_cost_check.py

python analytics/SP-45-monthly-cost/cost_check.py                       # template only
python analytics/SP-45-monthly-cost/cost_check.py --cost cost.csv --directory dir.csv --days days.csv
```

`--cost` needs `--directory`, and `--days` needs both. The exports need these columns:

- cost: `u_user, u_period_type, u_year, u_month, u_shift_type, u_count, u_rate_snapshot, u_amount, u_currency`
- directory: `sys_id, name, manager` (from `sys_user`, with `manager` as the reference's sys_id)
- days: `u_user, u_date, u_shift_type` (from the submission table, one row per person per day)

Exit 0 is clean, 1 is findings, 2 is unreadable input.

## What "by manager" means in this pack

A person's cost goes to their **current** manager, read from the directory. A person with no manager is
shown under **Unassigned**; a person or manager missing from the directory is shown under **Unknown user**
or **Unknown manager**, so the total never loses money. The current-manager rule is a decision, not a
fact of the data: see open finding 3 in the criteria.

## Reconciliation states

| Finding | What it means |
|---------|---------------|
| `non-month-row` | A week row reached the cost check. The cost pages must sum month rows only. |
| `blank-shift-type` | A cost row with no shift type. It would show as `(Blank)`; it is still counted. |
| `user-not-in-directory` | A cost row whose person is not in the directory. Shown under Unknown user. |
| `manager-not-in-directory` | A person's manager is not in the directory, so their cost cannot roll up to a named manager. |
| `self-managed` | A person is their own manager. |
| `directory-duplicate` | The same `sys_id` appears twice in the directory. |
| `shift-total-mismatch`, `manager-total-mismatch` | The shift or manager breakdown does not sum to the month total. The Python cannot produce this; the check guards the report's grouping and the measures behind it. |
| `day-count-mismatch` | The drill-through shows a different number of days than the month cost counts. |
| `days-without-summary` | Day rows for a person, month and shift with no month row to explain them. |
| `summary-without-days` | A month count with no day rows behind it. The drill-through would be empty for it. |
| `bad-date` | A day that is not a real `YYYY-MM-DD` date. |

## What this pack does not check

- The pages themselves. The template has none of them (AC-1 to AC-3), and once built, their visuals and
  measures are not inspected here. AC-11 (money from measures only) waits for the pages.
- The Power BI relationships' behaviour at refresh. Whether a chain through `DimManager` filters as expected
  is a Desktop check, not something this pack can run.
- The manager as of each month. The directory holds only the current manager, so this pack cannot tell
  whether a past month's attribution was right at the time.

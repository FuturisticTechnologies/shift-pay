# SP-134 acceptance criteria — data analyst view

Source: Jira **SP-134** *Month-on-month payroll variance report* (futuristic.atlassian.net,
project SP, status In Progress, labels `future`, `role-payroll-hr`, parent SP-108
*Payroll and HR export*).

The Jira description: *Help payroll spot an unusual month before paying, by comparing
each employee's total with their recent average. Read-only over the summary snapshot,
with the same two money rules as the other reports.* The four bullets are:

1. Compare each employee's current month total with their recent average.
2. Identify and highlight unusual increases or decreases in payroll amounts.
3. Ensure the report is read-only and does not modify the source summary snapshot.
4. Apply the same two money rules followed in the other payroll reports.

Each criterion is checked two ways: an offline test proves the Script Include does it,
and the analyst checker recomputes it from the raw summary export, independently.

| ID | Criterion | Offline test (`payroll-variance.test.mjs`) | Analyst check (`variance_check.py`) |
|---|---|---|---|
| AC-1 | Each employee's current month is compared with a recent average | `AC-1 / AC-2`: a steady baseline of 100 gives a 5 move as within; the baseline is the mean of the three prior months | recomputed baseline and variance for every employee × currency × month; compared with the report export |
| AC-2 | Unusual increases and decreases are flagged, at or beyond the threshold | `an increase beyond the threshold…`; `a decrease beyond the threshold…`; `exactly at the threshold counts as a flag`; `the threshold is configurable` | `status` compared with the report; `largest moves` section |
| AC-3 | The two money rules: month rows only; money from the snapshot | `week rows are skipped and counted, and never reach a total`; `a row with no period type is not money and is skipped`; text amounts read as numbers | `non-month-skipped` (informational); only `u_period_type = 'month'` is summed; `u_amount` is the only money field read |
| AC-4 | Currencies are never added, converted or defaulted (BR-X6, PC-2) | `a second currency is its own row…`; `an amount with no currency stays apart…`; `every output row names exactly one currency` | `no-currency` finding for an empty code; currencies keyed separately, never combined |
| AC-5 | The baseline is the prior calendar months; a missing month is not zero | `a calendar month with no row is not counted as zero pay`; `a month with a row of zero… does lower the baseline`; `the baseline window crosses a year end`; `only the months immediately before…` | `baselineMonths` compared with the report; baseline recomputed from present months only |
| AC-6 | Too little history is `no-baseline`, not a variance | `the first month an employee has is no-baseline`; `fewer comparable months than minBaselineMonths` | the status is recomputed and compared |
| AC-7 | The report is read-only | `compute does not change the rows it was given`; `the same input gives the same output on every run`; `output is ordered by employee, then currency, then month` | the checker opens the export read-only and writes nothing |

## Assumptions the ticket leaves open (chosen here, configurable, need sign-off)

- **Baseline:** the mean of the employee's month totals for the **three calendar months
  before** the current one (`baselineMonths = 3`). A calendar month with no row is
  **not** counted as zero, because no row means no timesheet, not zero pay.
- **Minimum history:** at least **one** comparable prior month (`minBaselineMonths = 1`).
  Otherwise the status is `no-baseline`.
- **Threshold:** a move of **25%** or more in either direction is flagged
  (`threshold = 0.25`, inclusive).
- **Zero baseline:** no percentage is possible. Zero to some pay is an `increase`;
  zero to zero is `within`.
- **Unpaid months:** a month whose only rows are unpaid shift types (amount 0) **is** a
  month with a row, so it counts in the baseline and can pull it down.

These are business decisions. They are the first thing to confirm with payroll before the
report is trusted.

## Known gap, recorded not hidden

**The variance is on gross snapshot totals, not on payable amounts.** Deductions,
adjustments and corrections made after a month is computed are not in the summary
snapshot, so a month can look unusual for a reason the snapshot cannot see. The report
says *unusual*; it does not say *wrong*.

## Definition of done for the analyst

1. `node --test testing/unit/payroll-variance.test.mjs` passes (23 tests).
2. `python -m pytest tests/test_variance_check.py` passes (22 tests).
3. The checker, run on a period's summary export with the report export, reports
   **0 `report-mismatch`** findings and **0 `missing-in-report` / `extra-in-report`**.
4. Every `increase` or `decrease` is explained, or written down with its employee and
   month before sign-off.

## Out of scope here

- The report widget itself. This pack is the computation and its checks; wiring the
  Script Include into a Reporting or Reports widget is not part of these files.
- Deploying `ShiftPayVariance.js` to `sys_script_include`. It is in the repo; it is not
  yet on the instance.
- Changing any summary row. The checker and the Script Include only read.
- Table ACLs (POC, run as `admin`; CLAUDE.md, Scope).

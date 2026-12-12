# SP-86 — Reconcile report totals against the widget for August: acceptance criteria (data analyst)

**Ticket:** SP-86, Task, parent SP-4 "Power BI reporting layer". Done, resolved 2026-09-03.
**Ticket description:** tie the monthly cost figures in the report back to what the Manager Approval widget
shows for the same month.
**Closing comment (2026-09-03):** August reconciled across four reportees; report and widget agree to the
rupee. Both read the summary snapshot rather than live catalogue rates, so they cannot drift. The first
attempt was out by roughly double until the period-type filter was applied, the failure SP-46 exists to
prevent.

The ticket states AC-1. AC-2 to AC-7 are the analyst's translation of the closing comment into checks.

| ID | Criterion | Source | Checked by | Result |
|---|---|---|---|---|
| AC-1 | For August, the report's cost totals equal the Manager Approval widget's, per reportee and for the team. | Ticket | `reconcile.mjs`; `tests/reconcile.test.mjs` | **Pass**. INR 30,100 team total on both; per reportee agrees with the oracle. |
| AC-2 | Shift counts agree across the report, the widget and the oracle. | Analyst | `reconcile.mjs`; test "shift counts agree" | **Pass**. 41 shifts on all three. |
| AC-3 | Both widgets price from the summary snapshot, not the live catalogue. | Closing comment | `check_reconcile_sources.py` `catalogue-rate-in-money`; test "catalogue rate changes" | **Pass**. Neither reads `rate` for money, and changing or removing live rates leaves both totals unchanged. |
| AC-4 | Both widgets keep money reads to `u_period_type = 'month'`. | Closing comment, SP-46 | `check_reconcile_sources.py` `period-filter`; test "naive all-periods sum" | **Pass**. The naive all-periods sum is INR 60,200 (double), so a regression would fail the check. |
| AC-5 | The reconciliation runs the real server scripts, not a copy of their arithmetic. | Analyst | `reconcile.mjs` loads both `widget.server-script.js` files through the repo's vm loader | **Pass**. Both run with no errors. |
| AC-6 | The SP-46 guard the closing comment cites exists in the repo. | Closing comment | `check_reconcile_sources.py` `referenced-ticket-absent` | **Cannot confirm**. Nothing in the repo refers to SP-46. |
| AC-7 | The linked pull request for this work is on the branch the ticket names. | Jira Development field | `check_reconcile_sources.py` `linked-pr-declined`, `branch-name-mismatch` | **Not confirmed**. The linked pull request is DECLINED. The requested branch name does not exist; the checked-out branch is `feature/SP-86-Reconcile-report`. |

## Notes

- The check runs one month (August 2026) with four reportees and one deactivated shift type (SP-75). It shows
  the widgets agree on this data. It does not prove they agree on every month, currency or edge case.
- The reconciliation is single-currency. A mixed-currency window is not tested here.
- Branch: the request named `feature/SP-86-Reconcile-report-totals-against-the-widget`. The checked-out branch
  is `feature/SP-86-Reconcile-report`, at `main` with no SP-86 commits. The remote also has
  `feature/SP-86-Reconcile_report_totals_against_the_widget_for_August`. This pack is on the checked-out branch.

## How to re-check

```bash
node analytics/SP-86-reconcile-report/reconcile.mjs
node --test analytics/SP-86-reconcile-report/tests/reconcile.test.mjs
python analytics/SP-86-reconcile-report/check_reconcile_sources.py
python -m pytest analytics/SP-86-reconcile-report/tests -q
```

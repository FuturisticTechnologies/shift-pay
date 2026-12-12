# SP-44: Filter period type to month on every money measure. Acceptance criteria

Jira SP-44, subtask of SP-43 (Money measures read the summary snapshot only, Done). Label `reporting`.
Status in Jira: **Done**.

Ticket description: *"The summary table holds clipped week rows alongside month rows; without the
filter every money figure double-counts."*
Comment: *"The filter lives in the base measure so no page-level visual can forget it. Without it
every money figure double-counts the clipped week rows."*

Subject: `Power BI/ShiftPay-Reports.pbit` (the model template, read directly), `Power BI/README.md`
and `Power BI/additional-reports.md`, plus summary exports for reconciliation. Nothing here contacts
an instance or opens Power BI Desktop.

## Scope decision

"Money measure" is read as: any measure whose DAX reads `FactPay[u_amount]` or `FactPay[u_rate_snapshot]`
(money), **or** `FactPay[u_count]` (volume). Volume is included because the same week rows double the
shift counts the money figures are built from (`Shifts Paid`, `Weekend Shifts`, and so on). A measure
that combines others inherits the check through them.

## Acceptance criteria

| ID | Criterion | Proven by | Result on the shipped template |
|----|-----------|-----------|--------------------------------|
| AC-1 | Every measure that reads a money or volume column of `FactPay` filters `FactPay[u_period_type] = "month"` **in its own DAX**. The filter lives in the base measure. | `unfiltered-money-measure` | **Pass**: 7 of 9 read the column directly and all 7 filter |
| AC-2 | A measure that only combines other money measures inherits the filter through them, and is not flagged twice. | `derived, inherits filter` status | **Pass**: `Snapshot Gap`, `Weekend Share` |
| AC-3 | The filter uses the exact literal `"month"`. A weakened filter (an `OR`, or a different literal such as `"Month"`) does not count. | `period-filter-form` | **Pass** |
| AC-4 | No visual places a raw money or volume column of `FactPay`, which Power BI would sum with no filter. Visuals use the measures. | `implicit-aggregation` | **Pass**: no raw `FactPay` money or volume column in any visual or filter |
| AC-5 | Every measure a visual uses exists in the model. | `visual-unknown-measure` | **Pass** |
| AC-6 | Measures that read the live catalogue rate are only the documented exceptions. CLAUDE.md says money never comes from live rates. | `live-rate-read` | **Pass**: `Value At Current Rates` and `Rate Drift Rows` are the two exceptions. The first is labelled "DIAGNOSTIC ONLY" in `additional-reports.md`; the second is a drift count by design |
| AC-7 | The rule is written where a maintainer will look: the Power BI README. | `rule-not-documented` | **Pass** |
| AC-8 | Week and month rows reconcile in a summary export: clipped weeks partition each month, so week amounts sum to the month amount. | `week-month-mismatch` | **Pass** on `summary-period-sample.csv`; **fails** on `summary-bad-sample.csv` as designed |
| AC-9 | Every period type is `month` or `week`. Any other value is reported, because a month filter silently drops it. | `unknown-period-type` | **Pass** on the good sample; flagged on the bad one |
| AC-10 | Totals never add across currencies (PC-2 in CLAUDE.md). A summary that spans more than one currency is reported. | `multi-currency-sum`, `blank-currency` | **Pass** on the good sample; flagged on the bad one |
| AC-11 | A user with week rows also has a month row, or the report shows nothing for them. | `week-only-user` | **Pass** on the good sample; flagged on the bad one |
| AC-12 | A money amount has a rate snapshot behind it, and a zero rate on counted shifts is surfaced for a person to judge. | `amount-without-rate`, `zero-rate-snapshot` | **Pass** on the good sample; flagged on the bad one |

## Reconciliation on the good sample

`sample/reconcile-good.txt`: month rows total **42,000**, week rows total **42,000**, and an unfiltered
measure would report **84,000**, a **2.00x** overstatement. Month filtering gives the right figure; not
filtering doubles it, exactly as the ticket describes.

## Open findings

1. **The ticket is Done and the template passes its checks.** That matches. The gap is what the check
   cannot see, not a failure in the file: the `.pbix` the report is opened from is gitignored and is not
   in the repo, so its measures are not checked here. A measure edited inside Desktop and never saved
   back into the template would pass this pack and still double-count.
2. **Two measures read the live rate on purpose.** `Value At Current Rates` and `Rate Drift Rows` are
   exceptions to CLAUDE.md's rule. The first is labelled diagnostic only in `additional-reports.md`, which
   says it must never be put on a page a manager or employee reads. The second is a drift count by design.
   Both are allowlisted in `money_filter_check.py` with the reason. Any new live-rate measure is flagged.
3. **Volume measures are checked too.** Under the stricter reading the ticket's word "money" would leave
   `Shifts Paid` and the weekend and on-call counts unchecked. They double on the same rows, so they are
   checked. If you want money only, the scope note above is the one line to change.
4. **The branch has diverged from `main`.** `main` has 37 commits this branch does not, and the branch
   has 59 of its own. The diff against `main` (23 files) includes `tools/vault` files that `main` has
   and this branch lacks. Bring the branch up to date with `main` before raising the PR, or the PR will
   show those changes.

## How to verify

```
python -m pytest tests/test_money_filter_check.py
python analytics/SP-44-period-filter/money_filter_check.py
python analytics/SP-44-period-filter/money_filter_check.py --summary analytics/SP-44-period-filter/sample/summary-period-sample.csv
python analytics/SP-44-period-filter/money_filter_check.py --summary analytics/SP-44-period-filter/sample/summary-bad-sample.csv
```

Exit codes: 0 clean, 1 findings, 2 unreadable input. The shipped template and the good sample exit 0.
The bad sample exits 1 on purpose.

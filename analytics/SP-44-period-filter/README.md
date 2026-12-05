# SP-44 analyst pack: filter period type to month on every money measure

Checks that every money figure in the Power BI model filters `u_period_type = "month"`, so the clipped
week rows in the summary table are never counted twice. The criteria, the scope decision and the open
findings are in [ACCEPTANCE-CRITERIA.md](ACCEPTANCE-CRITERIA.md).

## Files

| Path | What it is |
|------|------------|
| `ACCEPTANCE-CRITERIA.md` | AC-1 to AC-12, the result on the shipped template, the reconciliation, and four open findings |
| `money_filter_check.py` | Stdlib checker: the measures' DAX (transitively), the visuals, the README rule, and optionally a summary export |
| `sample/summary-period-sample.csv` | Clean summary export: three users, month and week rows, one currency. Month rows total 42,000; week rows total 42,000. |
| `sample/summary-bad-sample.csv` | Deliberately broken export: an unknown period type, a week-only user, a zero rate, a blank currency, a multi-currency summary, and week rows that do not partition their month |
| `sample/measure-filter-report.csv` | Every measure in the template: its status, whether it reads money or volume, its raw columns and the measures it uses |
| `sample/template-check.txt` | The checker's output on the shipped template |
| `sample/reconcile-good.txt` | The checker's output on the clean export: totals and the 2.00x overstatement an unfiltered measure would show |
| `sample/reconcile-bad.txt` | The checker's output on the broken export: all seven findings |
| `../../tests/test_money_filter_check.py` | 32 pytest tests: each rule on a synthetic template or summary, plus the shipped template and both samples |

## Run it

```
python -m pytest tests/test_money_filter_check.py

python analytics/SP-44-period-filter/money_filter_check.py                       # the template and README
python analytics/SP-44-period-filter/money_filter_check.py --summary <export.csv> # and reconcile an export
python analytics/SP-44-period-filter/money_filter_check.py --csv measures.csv --json
```

The export needs these columns: `u_user, u_period_type, u_period_start, u_year, u_month, u_shift_type,
u_count, u_rate_snapshot, u_amount, u_currency`. Export them from the `u_shift_submission_summary` table
(the Table API query in `Power BI/README.md` §3, `FactPay`, lists the same fields). Exit 0 is clean,
1 is findings, 2 is unreadable input.

## How a measure is judged

- It is **money-bearing** if its DAX reads `FactPay[u_amount]` or `FactPay[u_rate_snapshot]`, or `FactPay[u_count]`
  (volume), directly or through a measure it uses.
- It is **filtered** if it contains `FactPay[u_period_type] = "month"` itself.
- It is **derived** if it reads no `FactPay` column directly and every money measure it uses is filtered.
  It inherits the filter and is not reported separately.
- Anything else that reads money is **UNFILTERED** and reported once, on the measure that reads the column.

## The reconciliation's states

| Finding | What it means |
|---------|---------------|
| `week-month-mismatch` | Weeks for a user, month and shift do not sum to the month row. Clipped weeks should partition the month. |
| `week-only-user` | Week rows with no month row. The report shows nothing for that person. |
| `unknown-period-type` | A period type other than `month` or `week`. A month filter drops it silently. |
| `multi-currency-sum` | The export spans more than one currency. A single Total Pay would add them. |
| `blank-currency` | A row with no currency. It cannot be totalled. |
| `amount-without-rate` | An amount with a zero rate snapshot. It cannot be explained from the row. |
| `zero-rate-snapshot` | Counted shifts at a zero rate. Expected for unpaid shift types, suspicious for anything else. |

## What this pack does not check

- It reads the template, not the `.pbix`. The `.pbix` is gitignored and is where the report is opened.
- It reads the DAX as written. It does not evaluate the measures, so a correct-looking formula that
  returns the wrong number is not caught here. The reconciliation exports are the check for numbers.
- The reconciliation assumes clipped weeks partition their month, as the summary table is built. A future
  change to how weeks are clipped would show up as `week-month-mismatch` on real data, which is the
  intended signal.

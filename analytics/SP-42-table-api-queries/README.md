# SP-42 analyst pack: Table API queries and refresh notes

Checks the Power BI model template against the ticket: one query per table, only the columns the
report uses, a shared `fnNow` that keeps its refresh guards, and refresh notes that match the
model. The criteria and open findings are in [ACCEPTANCE-CRITERIA.md](ACCEPTANCE-CRITERIA.md).

## Files

| Path | What it is |
|------|------------|
| `ACCEPTANCE-CRITERIA.md` | AC-1 to AC-9, the result on the shipped template, and the four open findings |
| `query_check.py` | Stdlib checker: reads the `.pbit` model and layout and the README query table |
| `sample/query-usage.csv` | Every fetched field, its status (used, unused, key) and what uses it |
| `sample/findings.json` | The checker's findings on the shipped template, as JSON |
| `../../tests/test_query_check.py` | 25 pytest tests: each rule on a synthetic template, plus the shipped template |

## Run it

```
python -m pytest tests/test_query_check.py

python analytics/SP-42-table-api-queries/query_check.py                  # shipped template and README
python analytics/SP-42-table-api-queries/query_check.py --csv usage.csv  # column-usage table
python analytics/SP-42-table-api-queries/query_check.py --json           # findings as JSON
```

Options: `--template <file.pbit>` and `--readme <README.md>` point it at another copy. Exit 0 is
clean, 1 is findings, 2 is unreadable input.

## How "used" is decided

A column is used when any of these reference it:

- a DAX measure (`Table[Column]` in any of the model's measures)
- a relationship end
- a sort-by column
- a visual's Column field or filter, resolved through the visual's query alias

A visual's Measure field is a model measure, so it is not a column use. Its columns are counted
through the measure's DAX. The key field `sys_id` is kept for refresh identity and is exempt from
the unused check.

## Reading the visual-source findings

Each visual's Select item carries a label such as `DimShiftType.name`. When the label names a
different table from the query the visual is built on, the checker counts the column under the
label's table and reports `visual-source-mismatch`. That label is the author's intent. The query
is the one that will be run, and it cannot supply the column.

## What this pack does not check

- It does not run a refresh. Whether the instance answers each field list is a Power BI Desktop
  check, against a live instance (see `Power BI/README.md` §2 and §7).
- It reads only the template. The shipped `ShiftPay.pbix` is gitignored and is not in the repo, so
  its seven queries (with `Corrections`) are not checked here.
- Visual references in the layout are read as written. A visual that is deleted from the report
  but still in the file is still counted.

# Onboarding data quality — what is checked (SP-279)

Each field named in `rules.json` is checked for every worker. The rules are an input because what a
valid tax code, account number or sort code looks like depends on the payroll provider and country;
the tool assumes none.

| Problem | Meaning |
| --- | --- |
| `MISSING` | The value is blank, or a placeholder: `N/A`, `NA`, `null`, `none`, `TBC`, `TBA`, `unknown`, `-`, `?` (any case). A placeholder is treated as no value rather than a value that fails its rule. |
| `INVALID` | The value is present but does not match the field's `pattern`, or for a `positive_amount` field is not a positive amount with at most two decimal places. |

**Completeness** is complete workers divided by workers onboarded, as a percentage to two places,
half up, by onboarding month and field. The `ALL` rows follow the individual months.

## Personal data

`onboarding-errors.csv` names the worker, month, field and problem and **never the value**. Bank
details and tax codes do not belong in an analysis file that gets emailed or committed.

## Delay causes

`delays.csv` records the field that held up a worker's first payment. The tool ranks the fields by
the number of workers delayed, then by total days. `with_data_problem` counts the delayed workers
who also have a `MISSING` or `INVALID` result in that field, so a delay with no matching data problem
(the data looked fine but payment was held anyway) is visible as a gap between the two columns.

## What is not covered

Whether a bank account really exists, and whether a tax code is the right one for the worker, cannot
be known from the extract. Only the format is checked.

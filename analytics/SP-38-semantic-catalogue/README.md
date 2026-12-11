# SP-38 — add the semantic catalogue columns (data analyst pack)

Jira **SP-38** — *Add the semantic catalogue columns* (subtask of SP-37, status Done).

> oc_role, allow_weekday, allow_weekend_holiday, day_category and color_hex. New columns on
> this application's tables are created without the u_ prefix. Pre-existing u_ fields keep
> their names.

This pack checks the schema those columns live in, and tests that the rules read them by
their unprefixed names.

## Files

| File | Purpose |
|---|---|
| `ACCEPTANCE-CRITERIA.md` | the criteria, each mapped to its test and check; open items |
| `schema_check.py` | stdlib-only check of `sys_dictionary` and `sys_choice` exports |
| `sample/sys_dictionary-sample.csv` | a synthetic dictionary with the schema correct |
| `sample/sys_choice-sample.csv` | the matching choice values, including an inactive one |
| `sample/sys_dictionary-bad.csv` | a dictionary with the defects the checker should catch |
| `sample/sys_choice-bad.csv` | choices with a missing value |
| `../../testing/unit/semantic-catalogue.test.mjs` | offline tests of how the rules read the columns (19 tests) |
| `../../tests/test_schema_check.py` | pytest for the checker (15 tests; CI runs this) |

## Run it

Offline tests:

```
node --test testing/unit/semantic-catalogue.test.mjs
node --test "testing/unit/*.test.mjs"
```

The checker, on the samples:

```
python analytics/SP-38-semantic-catalogue/schema_check.py analytics/SP-38-semantic-catalogue/sample/sys_dictionary-sample.csv --choices analytics/SP-38-semantic-catalogue/sample/sys_choice-sample.csv
```

Exit status `0` means no findings; `1` means at least one.

Pytest, the same way CI runs it:

```
python -m pytest tests/test_schema_check.py
```

## Exporting the schema

Two exports, from the instance's usual credentials (kept in `connection.txt`, never in this
repo). Use the list view as CSV, or the Table API:

```
https://<instance>/api/now/table/sys_dictionary
  ?sysparm_query=nameIN<shift-type-table>,<submission-table>
  &sysparm_fields=name,element,internal_type
  &sysparm_display_value=false

https://<instance>/api/now/table/sys_choice
  ?sysparm_query=name=<shift-type-table>^elementIN<oc_role>,<day_category>
  &sysparm_fields=name,element,value,label,inactive
  &sysparm_display_value=false
```

Replace the bracketed names with the tables from `CLAUDE.md` (the shift type table is
`x_1995110_shift_0_shift_type`; the submission table is `x_1995110_shift_0_u_shift_submission`).

## Reading the result

- **`missing-column`** — a semantic column is not on the shift-type table. The rules read it
  as its default, so the configError banner will fire.
- **`wrong-type`** — a column exists with the wrong kind. A boolean stored as a string reads
  unreliably.
- **`prefixed-copy`** — a `u_`-prefixed twin exists. The rules ignore it, so anyone editing the
  twin changes nothing. Delete it, or check which copy the people editing are using.
- **`choice-mismatch`** — oc_role or day_category has a choice the rules do not know, or is
  missing one they need.
- **`preserved-missing`** — a pre-existing u_ field the code still reads is gone.

## Known limits

- The checker reads exports; it does not inspect the instance live. Run it on exports taken
  at the same time.
- It does not check the values stored on each catalogue row. Those are the SP-37 checker's job.
- Two open items are recorded in `ACCEPTANCE-CRITERIA.md`: a stale `u_allow_*` comment in the
  calendar widget (comment only), and the stored type of `currency`, which the README and the
  code describe differently. Neither is changed by this pack.

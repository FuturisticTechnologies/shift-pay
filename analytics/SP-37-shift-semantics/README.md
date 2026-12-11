# SP-37 — shift semantics are data-driven and keyed by sys_id (data analyst pack)

Jira **SP-37** — *Shift semantics are data-driven and keyed by sys_id* (task, Done, parent
SP-3 *Shared business rule layer*).

> Display name and description become cosmetic; meaning moves into catalogue columns so
> renaming a shift type changes no behaviour.

This pack is the analyst's side of that rule: the acceptance criteria as checks, offline
tests of the rules code, and a checker that runs over exports of the shift-type catalogue.

## Files

| File | Purpose |
|---|---|
| `ACCEPTANCE-CRITERIA.md` | the criteria, each mapped to its test and check |
| `catalogue_check.py` | stdlib-only checker over exports of `x_1995110_shift_0_shift_type` |
| `sample/catalogue-before.csv` | a synthetic catalogue matching the backfill's intent |
| `sample/catalogue-after-rename.csv` | the same rows, renamed, semantics unchanged |
| `sample/catalogue-bad.csv` | a catalogue with the defects the checker should catch |
| `../../testing/unit/shift-semantics.test.mjs` | offline tests of `ShiftPayCalendarRules` (13 tests) |
| `../../tests/test_catalogue_check.py` | pytest for the checker (24 tests; CI runs this) |

## Run it

Offline tests:

```
node --test testing/unit/shift-semantics.test.mjs
node --test "testing/unit/*.test.mjs"
```

The checker:

```
python analytics/SP-37-shift-semantics/catalogue_check.py analytics/SP-37-shift-semantics/sample/catalogue-before.csv
python analytics/SP-37-shift-semantics/catalogue_check.py analytics/SP-37-shift-semantics/sample/catalogue-after-rename.csv --before analytics/SP-37-shift-semantics/sample/catalogue-before.csv
python analytics/SP-37-shift-semantics/catalogue_check.py analytics/SP-37-shift-semantics/sample/catalogue-before.csv --backfill-check
```

Options: `--before FILE` proves a rename changed no semantics; `--backfill-check` confirms the
one-time backfill's intended values; `--co-disabled` turns off the consumes_co count when CO
is off. Exit status `0` means no findings; `1` means at least one.

Pytest, the same way CI runs it:

```
python -m pytest tests/test_catalogue_check.py
```

## Exporting the catalogue

Export `x_1995110_shift_0_shift_type` as CSV from the list view, or with the Table API using
the instance's usual credentials (kept in `connection.txt`, never in this repo). Include the
inactive rows as well; the checker skips them, and it is useful to see them.

```
https://<instance>/api/now/table/x_1995110_shift_0_shift_type
  ?sysparm_fields=sys_id,name,active,oc_role,allow_weekday,allow_weekend_holiday,day_category,rate,currency
  &sysparm_display_value=false
```

## Before a rename or re-description in production

1. Export the catalogue to `before.csv`.
2. Make the change.
3. Export to `after.csv`.
4. Run `catalogue_check.py after.csv --before before.csv`.

It must report no `semantics-changed` and no `row-added` / `row-removed`. A rename is
expected to show nothing; anything else means the rename was not just a rename.

## Reading the result

- **Active shift types, by oc_role and by day_category** — a quick picture of the catalogue.
- **`bad-day-category`, `bad-oc-role`, `bad-boolean`** — a column the rules cannot read.
- **`co-role-count`** — zero or two consumes_co rows while CO is enabled. Two is the dangerous
  case: which one the rules use would depend on names.
- **`no-currency`** — a paid shift type with no currency. No currency is assumed, so its
  amounts cannot be read.
- **`semantics-changed`** — a sys_id whose behaviour-driving columns changed. Names are ignored.

## Known limits

- The checker validates data and compares exports. It does not run the rules. The offline
  tests run the rules against fixtures, and they are the evidence that the code reads the
  columns correctly.
- `--backfill-check` is for the one-time migration. It names eight shift types on purpose;
  once the backfill has run, it has no further use.
- The dropdown order follows the catalogue's name sort, so a rename can reorder the list. That
  is presentation, and the checker does not look at it.

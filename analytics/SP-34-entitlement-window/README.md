# SP-34 — seven weekday entitlement window (data analyst pack)

Jira **SP-34** — *Seven weekday entitlement window* (subtask of SP-32, status Done,
label `co`).

> The window counts weekdays, not calendar days. A CO can only be taken on a
> weekday inside an unconsumed window.

This pack is the analyst's side of that rule: the acceptance criteria written as
checks, offline tests that prove the Script Include meets them, and a checker an
analyst can run over an export of the entitlement table.

## Files

| File | Purpose |
|---|---|
| `ACCEPTANCE-CRITERIA.md` | the criteria, each mapped to its test and to the analyst check |
| `window_check.py` | stdlib-only checker over an export of `x_1995110_shift_0_shift_co_entitlement` |
| `sample/entitlement-export-sample.csv` | a synthetic export (placeholder ids) that the checker passes |
| `../../testing/unit/entitlement-window.test.mjs` | offline tests of `ShiftPayEntitlements` against the real source (16 tests) |
| `../../tests/test_entitlement_window.py` | pytest for the checker (29 tests; CI runs this) |

## Run it

Offline unit tests (no instance needed):

```
node --test testing/unit/entitlement-window.test.mjs
node --test "testing/unit/*.test.mjs"
```

The checker, against an export:

```
python analytics/SP-34-entitlement-window/window_check.py analytics/SP-34-entitlement-window/sample/entitlement-export-sample.csv --as-of 2026-12-03
python analytics/SP-34-entitlement-window/window_check.py export.csv --as-of 2026-12-03
```

`--as-of` counts open windows that expired unused before that date. Exit status
`0` means every row passed; `1` means at least one finding, each named with its
line, code and detail.

Pytest, the same way CI runs it:

```
python -m pytest tests/test_entitlement_window.py
```

## Exporting the table

Download the list view as CSV, or use the Table API with the instance's usual
credentials (kept in `connection.txt`, never in this repo):

```
https://<instance>/api/now/table/x_1995110_shift_0_shift_co_entitlement
  ?sysparm_query=oc_date>=2026-07-01^ORDERBYoc_date
  &sysparm_fields=sys_id,u_user,oc_date,u_oc_window_end,u_oc_entry,u_co_entry,u_co_date
  &sysparm_display_value=false
```

Use `sysparm_display_value=false` so the link fields come back as sys_ids. The
checker needs the link fields to tell whether a consumption is linked to its entry.

## Reading the result

- **Rows with findings** should be `0`. A `calendar-day-window` finding is the
  defect SP-34 exists to prevent: the window was counted in calendar days.
- **Consumed / Open** show how the entitlements are being used.
- **Open but already expired** is the business signal: CO entitlement granted and
  then lapsed unused. A rising count means staff are losing a day off they earned.
- **Open windows by employee** shows who is holding entitlement right now.

## Why the checker recomputes the window

The checker does not trust `u_oc_window_end`. It recomputes the seventh weekday
after each grant in Python and compares. The widget's arithmetic
(`_nthWeekdayAfter`) is deliberately not reused, so the two can disagree and the
disagreement is reported rather than hidden.

## Known limits

- **Public holidays count as weekdays**, in the code and in the checker alike.
  SP-34 says weekdays. Whether that is what the business means is open; see
  `ACCEPTANCE-CRITERIA.md`.
- The checker sees only the entitlement table. Whether a CO was allowed on that
  date for that employee (the catalogue flags and the calendar rules) is covered by
  `calendar-rules.test.mjs`, not re-derived here.
- Dates are read as exported. Compare one row against the instance before concluding
  anything from a single date.

## Working-tree note

The `fake-glide.mjs` fix that makes `setLimit` apply after `orderBy` is a change to
the shared test helper, made on this branch but not committed. The `orderByDesc`
addition used by the SP-27 audit tests lives on `feature/SP-27-Audit-row` and is not
on this branch.

# SP-27 / SP-29 — audit row per manager day correction (data analyst pack)

Jira **SP-27** — *Write an audit row per correction* (subtask of SP-25 *Manager
day correction with mandatory reason*, status Done, label `data`).

> A manager correcting a submitted day must leave one audit row recording who
> changed which day, from what to what, why, and when — and the employee's own
> comment on that day must be left alone.

This pack is the analyst's side of that story: the acceptance criteria written
as checks, offline tests that prove the widget meets them, and a checker an
analyst can run over an export of the audit table.

## Files

| File | Purpose |
|---|---|
| `ACCEPTANCE-CRITERIA.md` | the criteria, each mapped to the test that enforces it |
| `audit_quality.py` | stdlib-only data-quality checker over an audit-table export |
| `sample/audit-export-sample.csv` | a synthetic export (placeholder ids) the checker passes |
| `../../testing/unit/manager-correction-audit.test.mjs` | offline tests of the widget's correction path (SP-27 guards, SP-29 audit row) |
| `../../tests/test_audit_quality.py` | pytest for the checker (CI runs this) |

## Run it

Offline unit tests (no instance needed):

```
node --test testing/unit/manager-correction-audit.test.mjs
node --test "testing/unit/*.test.mjs"
```

The checker, against an export:

```
python analytics/SP-27-audit/audit_quality.py analytics/SP-27-audit/sample/audit-export-sample.csv
python analytics/SP-27-audit/audit_quality.py export.csv --since 2026-10-01
```

Exit status `0` means every row passed; `1` means at least one row has a
finding. Each finding names its line, its code and its detail.

Pytest, the same way CI runs it:

```
python -m pytest tests/test_audit_quality.py
```

## Exporting the audit table

The table is `x_1995110_shift_0_shift_day_change`. Either download the list
view as CSV, or use the Table API with the instance's usual credentials (kept
in `connection.txt`, never in this repo):

```
https://<instance>/api/now/table/x_1995110_shift_0_shift_day_change
  ?sysparm_query=changed_on>=2026-10-01^ORDERBYchanged_on
  &sysparm_fields=sys_id,user,date,previous_shift,new_shift,reason,changed_by,changed_on
  &sysparm_display_value=false
```

Use `sysparm_display_value=false` so `user`, `previous_shift` and `new_shift`
come back as sys_ids the checker can de-duplicate on. The checker's summary
then names the manager by `changed_by` in the same form.

## Reading the summary

The checker prints four things an analyst reads first:

- **Rows with findings** — should be `0`. Anything else is an audit row that
  does not meet SP-29 and should be looked at before it is reported.
- **Corrections by manager** — volume per manager. A sudden spike is the
  first thing to look at.
- **Transitions (previous → new)** — which shifts are being changed to which.
  A large `(cleared)` count is worth a question to the business.
- **Most common reasons** — reasons are free text; the top five show whether
  managers are giving real reasons or a placeholder.

## Known limits

- The checker judges each row on its own, plus duplicates. It cannot tell
  whether a correction was *allowed* for that employee on that date (the
  allowed-shift rules live in the catalogue and the calendar rules, not in
  the audit table). That guard is enforced at write time and covered by the
  offline tests, not re-derived here.
- Dates and times are read as the export gives them. A timezone shift between
  instance and export would move an end-of-day correction onto the next day;
  compare one row against the instance before concluding anything.
- `reserveForNew` in `Script Includes/ShiftPayEntitlements.js` treats a cleared
  day (`newShift = null`) as needing a CO whenever CO is enabled and the catalogue
  has no `consumes_co` row, because `null === null`. `validateCatalogue` reports
  that catalogue as a `configError` banner, but does not block writes, so the
  path is reachable on a misconfigured instance. The offline test fixture hit it
  before its catalogue had a CO row. It is recorded here, not changed by this pack.

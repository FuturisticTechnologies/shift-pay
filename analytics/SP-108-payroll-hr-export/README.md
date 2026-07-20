# SP-108 — Payroll and HR export: analyst pack

Data-analyst pack for the SP-108 epic (BRD module 3). It does three things:

1. **Validates a payroll export file** against the approved summary and the timesheet statuses
   (`validate_export.py`). The export job is not built, so the validator is ready for the file it will
   produce.
2. **Measures how much of the epic the repo contains** (`epic_check.py`), requirement by requirement,
   and checks the ticket citations the epic relies on.
3. **Holds the acceptance criteria** with their BRD and ticket references (`ACCEPTANCE-CRITERIA.md`).

It reads the repo and sample files only. It does not call Jira, the ServiceNow instance or any network
service, and it changes no application code.

## Files

| Path | Purpose |
|---|---|
| `ACCEPTANCE-CRITERIA.md` | Criteria with BRD and ticket references, repo state, wrong citations, open questions. |
| `validate_export.py` | Checks a payroll CSV against the summary snapshot and timesheet statuses. |
| `epic_check.py` | Readiness check: searches the repo for each BRD requirement and flags wrong citations. |
| `sample/export-reference.csv` | A correct August export. The validator must pass it with 0 findings. |
| `sample/summary-august.csv` | Summary snapshot for August: month and week rows, three employees. |
| `sample/timesheets-august.csv` | Timesheet status per employee. E003 is still submitted. |
| `sample/jira-SP-108.json` | Snapshot of the epic, its children and the tickets it cites (read 2026-12-03). |
| `tests/test_epic_pack.py` | 16 tests: validator cases, readiness detectors on synthetic repos, the real repo. |

## Run it

From the repo root:

```
python analytics/SP-108-payroll-hr-export/validate_export.py --export analytics/SP-108-payroll-hr-export/sample/export-reference.csv --summary analytics/SP-108-payroll-hr-export/sample/summary-august.csv --timesheets analytics/SP-108-payroll-hr-export/sample/timesheets-august.csv --month 2026-08
python analytics/SP-108-payroll-hr-export/epic_check.py
python -m pytest analytics/SP-108-payroll-hr-export/tests -q
python -m flake8 analytics/SP-108-payroll-hr-export --select=E9,F63,F7,F82
```

Expected: the validator prints `findings: 0` (exit 0). The readiness check exits 1 because it reports the
four wrong ticket citations. The tests pass (16). flake8 is clean.

## Validator exit codes

| Code | Meaning |
|---|---|
| 0 | No findings. |
| 1 | One or more findings, each with a category, the line and the reason. |
| 2 | An input file could not be read. |

## What the validator guards against

- **Double-counting (AC-7, SP-125).** The summary holds month rows and the clipped week rows. The
  validator reads month rows only. A naive export of all rows fails with `duplicate-line`,
  `line-mismatch` and `total-mismatch`; the test suite checks this.
- **Unapproved timesheets (AC-5).** A line for an employee who is not approved is `unapproved-included`.
- **Cross-currency totals (BR-X6a).** An employee's lines in more than one currency are not summed.
- **Re-run safety (FR-X5).** A second export for the same month must give the same lines.

## What it does not do

- It does not produce the export. The job, the CSV writer and the attachment are not in the repo.
- It does not check the file in the instance. It validates a file a person gives it.
- Its oracle is the summary snapshot. If the snapshot is wrong, the validator agrees with the wrong number.
  Reconciling the snapshot to the widget is SP-86's job, not this pack's.

## Ticket citations

The epic and its children cite four tickets that do not match their subject (see
`ACCEPTANCE-CRITERIA.md`). `epic_check.py` reports each one as `reference-mismatch`. Fix them in Jira.
The check reads the snapshot in `sample/jira-SP-108.json`; it does not query Jira, so re-run the snapshot
after Jira changes.

## Known limits

- `epic_check.py` is text search over code files. A requirement can be implemented under a name the
  regex does not match, and a regex can match unrelated text. The state column is evidence, not proof.
  The evidence list in the JSON output shows which files matched.
- The notifier counts as evidence only for the rows it covers (FR-X6, FR-X7, FR-X8, §11).
- The sample data is invented for August 2026 and is not from the instance.

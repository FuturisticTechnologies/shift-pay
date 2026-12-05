# SP-126 — Export run log table: analyst pack

Data-analyst pack for SP-126 (FR-X6, FR-X8, BRD section 12). The ticket is To Do and the table does not
exist yet. This pack checks the three things that can be checked now:

1. **The BRD requirements against the proposed table**: every requirement has a column, no column carries
   the `u_` prefix, and the total is per currency (`sample/run-log-table.json`).
2. **The code against the BRD**: which fields `ShiftPayExportNotifier` already writes, and which fields the
   installer probes (`run_log_schema.py`, read from the repo source, not copied).
3. **The run record contract**: each rule the log must obey, with sample records that pass and tests that
   break each rule on purpose (`tests/test_run_log.py`).

It does not call Jira, the instance, or GitHub, and it changes no application code.

## Files

| Path | Purpose |
|---|---|
| `ACCEPTANCE-CRITERIA.md` | Criteria, proposed table, code state, installer gap, open questions. |
| `run_log_schema.py` | Checker: table vs BRD, code vs BRD, run records vs contract; exit 1 on findings. |
| `sample/brd-run-log-requirements.json` | Each BRD requirement and the field that satisfies it. |
| `sample/run-log-table.json` | Proposed table design (not created in the instance). |
| `sample/run-records.json` | Three sample run records: failed, completed, completed with exclusions. Illustrative. |
| `sample/jira-SP-126.json` | Snapshot of the ticket (2026-12-04). |
| `tests/test_run_log.py` | 35 tests: code field lists, table coverage, each record rule, CLI. |

## Run it

From the repo root:

```
python analytics/SP-126-export-run-log-table/run_log_schema.py
python -m pytest analytics/SP-126-export-run-log-table/tests -q
python -m flake8 analytics/SP-126-export-run-log-table --select=E9,F63,F7,F82
```

Expected: the checker reports six `notifier-does-not-write` findings and one `installer-does-not-probe`
info, then exits 1. The three sample records pass. The tests pass (35). flake8 is clean.

## What the findings mean

- **Six fields are missing from the code.** `target_month`, `timesheet_count`, `total_value`, `status`,
  `started_on` and `finished_on` are not written by `ShiftPayExportNotifier`. Each is a BRD requirement
  (FR-X6) or an analyst addition under AC-8. The notifier can add them to `RUN_FIELDS`, but only once the table
  has the columns.
- **The installer would miss them.** Its `REQUIRED_FIELDS` lists the six fields the notifier already writes,
  so a table without the new columns passes the install probe.
- **The proposed table covers the BRD.** No requirement is missing a column, which is the check the table
  design has to pass.

## Limits

- The sample records are invented for the fixture, not taken from the instance.
- The checker reads field names from the source with a regex over `RUN_FIELDS` and `REQUIRED_FIELDS`. If those
  lists are reformatted, the parser must be updated; the tests check the current six names exactly.
- The pack cannot read the instance's dictionary. Confirming the columns and their types needs a `sys_dictionary`
  read on the instance once the table is created.

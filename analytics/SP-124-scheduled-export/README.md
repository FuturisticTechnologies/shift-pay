# SP-124 — Scheduled export on the configured working day: analyst pack

Data-analyst pack for SP-124 (FR-X1, BR-X7, BR-X8). Ticket is Done in Jira; this pack tests that status
against the code and the calculator. It does three things:

1. **Computes the run date** for any period, with a configurable Nth working day and a holiday list
   (`nth_working_day.py`).
2. **Checks the repo** for the scheduled job, the working-day helper and the holiday source, and flags the
   ticket's own inconsistencies (`repo_readiness.py`).
3. **Holds the acceptance criteria** with the evidence and open questions (`ACCEPTANCE-CRITERIA.md`).

It reads the repo and sample files only. It does not call Jira, the instance or GitHub.

## Files

| Path | Purpose |
|---|---|
| `ACCEPTANCE-CRITERIA.md` | Criteria, repo state, ticket evidence, open questions. |
| `nth_working_day.py` | Run-date calculator and CLI. |
| `repo_readiness.py` | Repo and ticket check; exit 1 when it has findings. |
| `sample/expected-run-dates.csv` | Seven hand-computed run dates, including weekend starts and a holiday. |
| `sample/holidays-sample.csv` | Illustrative holidays for the tests. Not a real calendar. |
| `sample/jira-SP-124.json` | Snapshot of the ticket, its dependencies, development panel and approval trail (2026-12-03). |
| `tests/test_scheduled_export.py` | 26 tests: calculator table, edge cases, CLI, readiness on the real repo and on synthetic repos. |

## Run it

From the repo root:

```
python analytics/SP-124-scheduled-export/nth_working_day.py --period 2026-11 --holidays analytics/SP-124-scheduled-export/sample/holidays-sample.csv
python analytics/SP-124-scheduled-export/repo_readiness.py
python -m pytest analytics/SP-124-scheduled-export/tests -q
python -m flake8 analytics/SP-124-scheduled-export --select=E9,F63,F7,F82
```

Expected: the calculator prints `2026-12-04` (2 Dec is a sample holiday). The readiness check exits 1 with
five items, as recorded in `ACCEPTANCE-CRITERIA.md`. The tests pass (26). flake8 is clean.

## Exit codes

| Tool | 0 | 1 | 2 |
|---|---|---|---|
| `nth_working_day.py` | date printed | not used | bad period, N or holiday file |
| `repo_readiness.py` | nothing flagged | findings | unreadable input |

## Rules the calculator encodes

- Working day: Monday to Friday, not in the holiday set.
- Run date: Nth working day of the **following** month (BR-X7 exports the prior month).
- N defaults to 3 (BR-X8). N below 1, or N beyond the month's working days, is an error.
- Periods must be `YYYY-MM` with a four-digit year and a two-digit month.

## What the readiness check finds today

- No scheduled export job in the repo (`job-absent`).
- The calendar's nth-working-day helper counts weekends only (`client-ignores-holidays`).
- No server-side nth-working-day function (`server-nth-absent`); the check looks only in Script Includes
  and server scripts, so the client helper is not counted.
- The holiday list depends on an instance property; the repo cannot verify it (`instance-dependent`, info).
- SP-124 cites SP-60 for the holiday fix, but SP-60 is the deployment path (`reference-mismatch`).
- SP-124 is Done while its development panel shows an OPEN PR with a failed build (`open-pr-with-failed-build`).

## Known limits

- The holiday sample is invented for the tests. Real holidays come from the instance's `cmn_schedule`.
- `repo_readiness.py` is text search. A job named in a way the patterns do not match would be missed; the
  `job-absent` finding is a question for the owner, not proof.
- The Jira snapshot is fixed at 2026-12-03. Re-record it after Jira changes.
- The calculator does not check the file or the export; see `analytics/SP-108-payroll-hr-export/`.

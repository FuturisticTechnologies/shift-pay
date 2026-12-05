# SP-125 — Re-running an export never double-counts: analyst pack

Data-analyst pack for SP-125 (FR-X5, AC-7). The ticket is in Test. This pack checks what can be checked
without the instance:

1. **Re-run safety at the summary level**: runs the real `ShiftPayAggregator` (from `Script Includes/`,
   unmodified) twice, five times, after edits, and for two users (`tests/rerun-simulation.test.mjs`).
2. **Amounts**: month rows against count × rate, the month-versus-week double-count, and clipped weeks.
3. **Repo readiness**: whether any code replaces an export file, writes the log entry, or recomputes by
   delete-then-insert (`rerun_repo_check.py`).
4. **The ticket's QA scenarios**, mapped to what this pack proves and what only the instance can prove
   (`sample/qa-scenarios.csv`).

It does not call Jira, the instance or GitHub, and it changes no application code.

## Files

| Path | Purpose |
|---|---|
| `ACCEPTANCE-CRITERIA.md` | Criteria, repo state, ticket evidence, QA scenarios, open questions. |
| `rerun_repo_check.py` | Repo and ticket check; exit 1 when it has findings. |
| `tests/rerun-simulation.test.mjs` | 9 Node tests (8 pass, 1 todo) against the real aggregator. |
| `tests/test_rerun_pack.py` | Python tests for the check, the scenario map, and the Node run. |
| `sample/qa-scenarios.csv` | The seven ticket scenarios plus the rate question, mapped to proof. |
| `sample/jira-SP-125.json` | Snapshot of the ticket, development panel and approval trail (2026-12-03). |

## Run it

From the repo root:

```
node --test analytics/SP-125-rerun-never-double-counts/tests/rerun-simulation.test.mjs
python analytics/SP-125-rerun-never-double-counts/rerun_repo_check.py
python -m pytest analytics/SP-125-rerun-never-double-counts/tests -q
python -m flake8 analytics/SP-125-rerun-never-double-counts --select=E9,F63,F7,F82
```

Expected: the simulation reports 8 pass and 1 todo, with no failures. The readiness check exits 1 with the
findings listed in `ACCEPTANCE-CRITERIA.md`. The pytest suite includes the Node run and skips it if Node is
not installed. flake8 is clean.

## The todo, and why it is not a failure

`a re-run after a rate change keeps the amounts on the original snapshot` is marked `todo`. It states the
ticket's expectation. The aggregator does the opposite by design, so the test fails when run, and node reports
it as a todo. That turns an open decision into a visible item instead of a silent pass. Once the decision is
made, either change the aggregator and remove the todo, or change the ticket and delete the test.

## What the simulation proves

- Re-running the summary recompute gives identical rows, for one run, five runs, and runs after edits.
- Month rows total the correct money; summing every row counts it twice.
- Clipped week rows for a month add up to the month total.
- A removed or changed day leaves no stale row, and another user's rows are left alone.

## What it does not prove

- The export file is replaced, and the log entry is replaced. The export job and its run table are not in the
  repo (SP-126 is To Do), so those are instance checks.
- The instance's tables behave like the fake GlideRecord. The fake models the calls the aggregator makes,
  and it is the same fake the existing unit tests use.

## Known limits

- `rerun_repo_check.py` is text search. A job written under a name its patterns do not match would be
  missed, so `export-file-absent` is a question for the owner, not proof.
- The Jira snapshot is fixed at 2026-12-03. Re-record it after Jira changes.

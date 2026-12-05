# SP-143 — Import historical months at go-live (analyst pack)

What this folder is: the data-analyst view of SP-143. It states the import rules from the ticket as tested code, checks what the repo and branch actually contain, and lists what blocks the ticket. **It does not import anything into ShiftPay.**

Read `ACCEPTANCE-CRITERIA.md` first for the status of each criterion.

## Files

| File | Purpose |
|---|---|
| `ACCEPTANCE-CRITERIA.md` | AC-1…AC-12 from the ticket, with status and evidence |
| `historical_contract.py` | The rules as code: `rate_for`, `validate_rows`, `price_rows`, `reconcile` (month / employee / cost centre, pay, hours, headcount), `HistoricalStore` (oldest-first, idempotent reload, locked amounts, year-to-date) |
| `import_readiness.py` | Read-only checker: repo, branch, BRD and Jira snapshot against the criteria |
| `sample/import-sample.json` | Synthetic employees, rate history (rate changes 1 Jul), three months that reconcile exactly |
| `sample/jira-SP-143.json` | Snapshot of the ticket (view evidence) with names replaced by roles |
| `tests/test_historical.py` | 29 tests on the contract |
| `tests/test_readiness.py` | 24 tests on the checker, including a smoke run on the live repo |

## Run

```
cd analytics/SP-143-historical-import
python -m pytest -q tests
python -m flake8 --select=E9,F63,F7,F82 .
python historical_contract.py          # loads the sample, reconciles each month
python import_readiness.py             # findings against the live repo
python import_readiness.py --json     # same, as JSON
```

Python 3.7+ standard library (tested on 3.12) plus pytest for the tests. No instance, no network, no ServiceNow access. The checker only reads files and runs `git log main..HEAD`, `git rev-parse`.

## What the checker reports today

Run on branch `feature/SP-143-Import-historical-months-at-go-live`: 3 blockers, 4 gaps, 3 info.

- **Blockers:** no import code anywhere in the repo; the aggregator reprices from the live catalogue, so a historical month would be restated; Jira says Done with no code on the branch.
- **Gaps:** no source tag; reconciliation is month-level only; no historical Power BI report, though the 3 Dec comment says one exists; the branch has no SP-143 commit, though the same comment says the code was pushed.
- **Info:** BRD 5.2 scope line; the Development panel is stale; five open questions.

## Notes for the reader

- **The ticket and the repo disagree.** The 3 Dec comment reports Python processing, Power BI reports and a push. None of that is in the repo or on the branch. The pack records the claim and the evidence gap; it does not assume either side is wrong. Someone should check whether the work exists on another branch or machine.
- **Rules are tested, not implemented.** `historical_contract.py` shows what a correct import must do. The contract tests prove the rules hold in the contract, not that the app does them.
- **Tolerance is a placeholder.** Pay ±0.5 currency unit and exact hours until the team agrees. Change `reconcile(pay_tolerance=...)` once agreed.
- **Test evidence not read.** `SP-143 Test Execution.xlsx` is attached to the ticket. The pack did not open it; it needs a manual check against AC-11.
- **Not committed.** Files are untracked. Add and commit them yourself.

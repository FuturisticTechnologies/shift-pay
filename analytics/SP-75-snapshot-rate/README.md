# SP-75 — Re-aggregate a deactivated shift type at its snapshot rate (data analyst pack)

Analyst pack for Jira SP-75 (Done, 2026-11-02), on branch `feature/SP-75-snapshot-rate`.
Acceptance criteria: [ACCEPTANCE-CRITERIA.md](ACCEPTANCE-CRITERIA.md).

## What it does

It drives the real `ShiftPayAggregator` Script Include, offline, through each way a shift type's rate
can move after days were logged, and checks the written summary against the approved rule.

| File | Purpose |
|---|---|
| `ACCEPTANCE-CRITERIA.md` | Criteria, approved rule, result for each |
| `scenarios.mjs` | Runs eight scenarios through the real aggregator and writes `sample/scenario-results.csv` |
| `sample/scenario-results.csv` | What each scenario wrote, the expected value, and whether it matches |
| `tests/snapshot-rate.test.mjs` | Node tests. Five pin what holds; three are `todo` for the open divergences |
| `check_snapshot_rate.py` | Reads the aggregator source and the docs for the regression and risk patterns |
| `tests/test_check_snapshot_rate.py` | Pytest for the checker, with fixture sources |
| `sample/jira-SP-75.json` | Ticket snapshot, comments, and the open question, read 2026-12-03 |

## Results on the repo as it stands

- Five scenarios match: unchanged, deactivated with unchanged rate, active rate change, deleted row with
  its snapshot, genuine zero.
- Three diverge:
  - **S4**: a deactivated type whose rate also changed is written at the new rate (₹600), not the rate it was
    worked at (₹1500). This breaks the approved rule.
  - **S6**: a null snapshot on a deleted type is written as a real rate of 0. This is the failure Geetha asked
    about in the ticket and no answer is recorded.
  - **S8**: a non-numeric catalogue rate writes `NaN` into the payroll amount.
- The source has no regression: the rate map does not filter on `active`, so the SP-80 fix stays in place.
- Deployment cannot be confirmed from the repo. TEST-CASES TC-SP-027 says the fix stays pending until the
  Script Include is redeployed.

## Run

```bash
node analytics/SP-75-snapshot-rate/scenarios.mjs
node --test analytics/SP-75-snapshot-rate/tests/snapshot-rate.test.mjs
python analytics/SP-75-snapshot-rate/check_snapshot_rate.py
python -m pytest analytics/SP-75-snapshot-rate/tests -q
```

`scenarios.mjs` overwrites `sample/scenario-results.csv` each time it runs.

## Limits

- The scenarios use the in-memory GlideRecord. Live catalogue behaviour, including the deployed version,
  is not tested.
- The checker reads text patterns. A rewrite that moves the logic will change which patterns match.
- Whether S4 and S6 should be fixed, and how, is a business decision the ticket leaves open.

# SP-78 — Pre-flight check for TC-SP-030 and TC-SP-031 (data analyst pack)

Analyst pack for Jira SP-78 (Done, 2026-12-02), on branch `feature/SP-78-pre-flight-check`.
Acceptance criteria: [ACCEPTANCE-CRITERIA.md](ACCEPTANCE-CRITERIA.md).

## What it does

It tests whether the pre-flight the ticket describes exists in the repo, and whether its assertions name the
right things. It does not run the pack and does not contact the instance.

| File | Purpose |
|---|---|
| `ACCEPTANCE-CRITERIA.md` | Criteria from the ticket and comments, and the result for each |
| `check_preflight.py` | Reads the pre-flight block of `run-case.mjs` and checks for the holiday property and the five table names |
| `tests/test_check_preflight.py` | Pytest. Builds runners with and without each assertion, and pins the repo's current state |
| `sample/expected-preflight-assertions.json` | The oracle: the holiday property, the five table options and their defaults, and the block markers |
| `sample/jira-SP-78.json` | Ticket snapshot and comment thread, read 2026-12-03 |

## Results on the repo as it stands

- **Holiday property (TC-SP-030): not asserted.** The pre-flight never reads `x_shiftpay.holiday_schedule`.
- **Five table names (TC-SP-031): none asserted.** `shift_table`, `lock_table`, `catalog_table`,
  `summary_table`, `entitlement_table`, each with its `x_1995110_shift_0_*` default, are absent from the
  pre-flight block.
- **Defaults are consistent.** Schema, server fallbacks and oracle agree. The existing
  `widget-table-defaults.test.mjs` passes 16/16.
- **Register behind the ticket.** TC-SP-030 and TC-SP-031 still read PENDING while SP-78 is Done.
- **Branch.** `feature/SP-78-pre-flight-check` has no SP-78 commits; it is at `main`.

## Run

```bash
python analytics/SP-78-pre-flight-check/check_preflight.py
python -m pytest analytics/SP-78-pre-flight-check/tests -q
node --test testing/unit/widget-table-defaults.test.mjs
```

## Limits

- A pass proves the assertions exist in the pre-flight block. It does not prove they fail on a broken
  instance. That needs a deliberate misconfiguration run against a PDI.
- The checker reads the block between the `1. Preflight` and `2. Authenticate` markers. If the pre-flight
  moves elsewhere, the checker reports `preflight-section-missing` rather than searching the whole file.
- The ticket's claim "passed on the latest run" is not reproduced here.

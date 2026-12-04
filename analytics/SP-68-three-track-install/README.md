# SP-68 — Three-track install runbook (data analyst pack)

Analyst pack for Jira SP-68, on branch `feature/SP-68-Three-track-install`.
The acceptance criteria are in [ACCEPTANCE-CRITERIA.md](ACCEPTANCE-CRITERIA.md).

## What it checks

`install_check.py` reads `SETUP.md` and tests it against the repository it describes:

- the four tracks exist and each names only its own dependencies (AC-1 to AC-3)
- every repo path the runbook names exists, with ZIP-only files reported as expected-absent (AC-4)
- no credential value is written into the runbook (AC-5)
- the Python probe order matches `testing/automation/run-case.mjs` (AC-6)
- the "nine automated cases" claim matches `testing/TEST-CASES-SHIFTPAY.md` (AC-7)
- the claim "no test runner at the root" holds against CI and `tests/` (AC-8, analyst-added)
- the claim "no holiday schedule is configured" agrees with SP-58's Done status (AC-9, analyst-added)

## Files

| File | Purpose |
|---|---|
| `ACCEPTANCE-CRITERIA.md` | Criteria from the ticket, the analyst's additions, and the current result for each |
| `install_check.py` | The checker. Standard library only. Exit 0 clean, 1 findings, 2 unreadable input |
| `tests/test_install_check.py` | Pytest. Builds a clean and broken SETUP.md in temp folders, then pins the repo's current state |
| `sample/jira-SP-68.json` | Snapshot of the ticket and the related SP-58 status, read on 2026-12-03 |
| `sample/broken-setup-fixture.md` | A deliberately broken runbook. Shows what each defect class looks like in real text |

## Run

From the repo root:

```bash
python analytics/SP-68-three-track-install/install_check.py
python analytics/SP-68-three-track-install/install_check.py --json
python -m pytest analytics/SP-68-three-track-install/tests -q
```

## What it found on the repo

Two findings, both real and both in SETUP.md's own words:

1. **`claim-contradicted`**: SETUP says "no test runner at the root", but `.github/workflows/python-package-conda.yml` runs `pytest` and flake8 on every push, and `tests/test_python_sources.py` exists.
   The runbook is wrong about the repo's tooling, not about the install. Track C's `testing/` is also not the only runnable part.
2. **`cross-ticket-stale`**: Track A says no holiday schedule is configured and the holiday branch is inert. SP-58 is Done and says the property was created. Either the runbook is stale or SP-58's claim is untrue; the repo cannot tell which.

The checker reports nothing about the tracks, the probe order, the automated-case count or credentials. Those pass.

## Limits

- The ZIP-only list is a judgement. If a file moves into git or out of the ZIP model, update `ZIP_ONLY`.
- The SP-58 status is a snapshot. The pack does not contact Jira or the instance.
- The checker reads the runbook's wording, so a rewrite that moves a dependency into a new section name will not be caught by `track-dependency-leak` unless the track heading stays `Track X —`.
- Nothing here runs the install. Whether Node, Python or Power BI Desktop actually install cleanly on a fresh machine is not tested.

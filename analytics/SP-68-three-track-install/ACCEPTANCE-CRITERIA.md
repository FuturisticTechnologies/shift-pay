# SP-68 — Three-track install runbook: acceptance criteria (data analyst)

**Ticket:** SP-68 "Three-track install runbook" (Subtask of SP-67, Done)
**Branch:** `feature/SP-68-Three-track-install`
**Ticket description:** SETUP.md splits the Power BI demo, the test pack and widget deployment into
independent tracks so nobody hunts for a build step that never existed.
**Ticket comment:** three independent tracks, each listing only its own dependencies, plus an
explicit statement that most of the repository has no build step.

The ticket states AC-1 to AC-3 and AC-4 to AC-7 are the analyst's translation of its intent
into testable checks. AC-8 and AC-9 are added by the analyst and are not in the ticket.

| ID | Criterion | Source | Checked by |
|---|---|---|---|
| AC-1 | SETUP.md has Tracks A, B and C as independent sections, plus D (rebuild), and the decision table lists all four. | Ticket | `track-missing`, `decision-table-incomplete` |
| AC-2 | Each track names only its own dependencies. Track A needs nothing installed, Track B needs Power BI Desktop, Track C needs Node, Python and Playwright. | Ticket | `track-a-not-zero-install`, `track-dependency-leak` |
| AC-3 | The runbook states that the repository has no build step. | Ticket | `no-build-statement-missing` |
| AC-4 | Every repo path the runbook names exists in the repo, or is a ZIP-only file the runbook says is absent from git. | Analyst | `path-missing` (ZIP-only names are reported as expected-absent, not defects) |
| AC-5 | No credential value is written into the runbook. | Analyst | `credential-literal` |
| AC-6 | The Python probe order the runbook states (`python`, `py`, `python3`) matches `testing/automation/run-case.mjs`. | Analyst | `probe-order-drift` |
| AC-7 | The "nine cases are automated, TC-SP-001 through TC-SP-009" claim matches the AUTOMATED rows of `testing/TEST-CASES-SHIFTPAY.md`. | Analyst | `automated-set-drift`, `automated-claim-missing` |
| AC-8 | Claims about the repo's own tooling hold. The runbook says there is no test runner at the root. | Analyst | `claim-contradicted` |
| AC-9 | Statements about the instance agree with the Done status of related tickets. The runbook says no holiday schedule is configured, and SP-58 is Done. | Analyst | `cross-ticket-stale` |

## Known results on the repo as it stands

| Criterion | Result | Evidence |
|---|---|---|
| AC-1, AC-2, AC-3 | Pass | Four tracks present; the leak rule finds nothing; the build-step statement is present. |
| AC-4 | Pass, with ZIP-only exceptions | `connection.txt`, `testing/automation/.env`, `testing/automation/node_modules`, `Power BI/ShiftPay.pbix` and `testing/automation/.auth` are absent from the clone, as the ZIP model expects. |
| AC-5 | Pass | No credential literal. |
| AC-6 | Pass | Runner probes `python`, `py`, `python3`, which the runbook matches. |
| AC-7 | Pass | TC-SP-001 to TC-SP-009 are AUTOMATED, nothing else. |
| AC-8 | **Fail** | The runbook says "no test runner at the root". The repo has a CI workflow that runs `pytest`, a root `tests/` folder, and root flake8 in CI. Testing/ is not the only runnable part. |
| AC-9 | **Fail** | Track A says "No holiday schedule is configured on this instance" and "the entire holiday branch is inert". SP-58 is Done and says the property was created. This check uses a snapshot. Re-run it after re-reading SP-58 in Jira. |

Re-run after any SETUP.md change:

```bash
python analytics/SP-68-three-track-install/install_check.py
python -m pytest analytics/SP-68-three-track-install/tests -q
```

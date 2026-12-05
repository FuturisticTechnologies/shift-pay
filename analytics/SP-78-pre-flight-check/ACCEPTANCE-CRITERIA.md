# SP-78 — Assert the two configuration findings as a pre-flight check: acceptance criteria (data analyst)

**Ticket:** SP-78, Task, parent SP-5 "Test automation and evidence pack". Done, resolved 2026-12-02.
**Ticket description:** TC-SP-030 and TC-SP-031 are real findings that produce no screenshot, so neither
is automated today.
**Ticket comments:** a pre-flight step asserts the holiday property exists (TC-SP-030) and that each of the
five configured table names resolves (TC-SP-031). It fails before the first test case, names any table that
does not resolve, and "passed on the latest run" (Maram Divyamadhuri, 2026-12-01). Approved by Yadagiri
Jupally on 2026-12-02.

The ticket states AC-1 to AC-3. AC-4 to AC-7 are the analyst's translation of the comments into checks.

| ID | Criterion | Source | Checked by | Result |
|---|---|---|---|---|
| AC-1 | A pre-flight runs before the first test case and asserts `x_shiftpay.holiday_schedule` exists (TC-SP-030). | Ticket | `check_preflight.py` `preflight-holiday-missing` | **Fail**. The pre-flight block in `run-case.mjs` never reads the property. |
| AC-2 | A pre-flight asserts each of the five configured table names resolves (TC-SP-031). | Ticket | `preflight-table-missing` (one per name) | **Fail**. None of the five names appear in the pre-flight block. |
| AC-3 | A failure names the exact table or property, and a fix. | Ticket comment | Expected behaviour; the existing pre-flight does this for its own checks (Playwright, `.env`, python-docx, case IDs). | **Not met** for AC-1 and AC-2: nothing is asserted, so nothing is named. |
| AC-4 | The five table names the pre-flight checks are the widget's configured defaults, with no drift between schema, server fallback and oracle. | Analyst | `defaults-drift` | **Pass**. Schema, server fallbacks and oracle agree. `widget-table-defaults.test.mjs` also passes (16/16). |
| AC-5 | The pre-flight is read-only against the instance (Table API GET only; no writes). | Analyst | Reviewed by reading. Not automated. | **Not verified**. No pre-flight code exists in the repo to review. |
| AC-6 | TEST-CASES TC-SP-030 and TC-SP-031 status agrees with the ticket. | Analyst | `register-behind-ticket` | **Behind**. Both still read PENDING while SP-78 is Done. |
| AC-7 | "Passed on the latest run" can be reproduced from the repo. | Ticket comment | `cannot-verify-offline` | **Cannot verify offline**. Needs a live run, and the assertions it cites are not in this branch. |

## What this means

- The ticket's central claim is that the pre-flight asserts both findings. **The repo does not contain
  those assertions.** The branch `feature/SP-78-pre-flight-check` is at `main` with no SP-78 commits, and
  the remote branch is the same. The pre-flight may exist in another branch or uncommitted work. The
  repo cannot show it.
- The existing pre-flight in `testing/automation/run-case.mjs` checks four things (Playwright installed,
  `.env` filled, python-docx available, case IDs valid). It does not check the holiday property or the
  table names. It is the right shape for the new assertions, which should follow the same "name the fix"
  style.
- The table-name defaults are consistent, so the assertions would have correct names to check against
  once they exist.

## How to re-check

```bash
python analytics/SP-78-pre-flight-check/check_preflight.py
python -m pytest analytics/SP-78-pre-flight-check/tests -q
node --test testing/unit/widget-table-defaults.test.mjs
```

The checker reads text and does not contact the instance. A pass means the assertions exist in the
pre-flight block. It does not show they fire on a broken instance.

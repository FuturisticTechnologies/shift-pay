# SP-75 — Re-aggregate a deactivated shift type at its snapshot rate: acceptance criteria (data analyst)

**Ticket:** SP-75, Task, parent SP-3 "Shared business rule layer". Done, resolved 2026-11-02.
**Ticket description:** the aggregator rate map reads active catalogue rows only, so a shift type
deactivated after being logged re-aggregates at zero.
**Approved business rule (admin, comment 2026-11-02):** previously logged shifts retain their
original applicable rates even if the shift type is later deactivated. Deactivation prevents future
use only and must not change historical records or their calculated values.

The ticket states AC-1 to AC-3. AC-4 to AC-7 are the analyst's translation of the approved rule and
of the open question in the comments. Each is checked by something in this pack.

| ID | Criterion | Source | Checked by | Result |
|---|---|---|---|---|
| AC-1 | A shift type deactivated after logging re-aggregates at its logged rate, not 0. | Ticket | `scenarios.mjs` S2; `tests/snapshot-rate.test.mjs` "approved rule" | **Pass** (₹1500, 3 days, ₹4500) |
| AC-2 | A rate change on an active type is re-snapshotted on the next recompute. | Design (TEST-CASES pricing) | `scenarios.mjs` S3 | **Pass** |
| AC-3 | A type whose catalogue row is deleted keeps the snapshot on the row it replaces. | SP-80 | `scenarios.mjs` S5, S7 | **Pass** |
| AC-4 | A deactivated type whose rate **also changed** keeps the rate it was worked at, as the approved rule says. | Approved rule | `scenarios.mjs` S4; `todo` test | **Fail**. Writes ₹600 (new rate) instead of ₹1500. The code prices deactivated types from the current catalogue, and the ticket's proposed fix (read the snapshot) is not what was implemented. |
| AC-5 | A missing snapshot is not silently recorded as a real rate of 0 (Geetha's open question, 2026-09-09). | Jira comment | `scenarios.mjs` S6; `todo` test; `check_snapshot_rate.py` `null-snapshot-as-zero` | **Fail**. Null snapshot on a deleted type becomes `0` and is saved as the new snapshot. |
| AC-6 | A non-numeric catalogue rate does not write NaN into the payroll amount. | Analyst | `scenarios.mjs` S8; `todo` test; `nan-unguarded` | **Fail**. `NaN` is stored in `u_amount`. |
| AC-7 | A genuine zero snapshot stays zero, not confused with a missing one. | Analyst | `scenarios.mjs` S7 | **Pass** |
| AC-8 | The deployed instance runs the fix. | Ticket Done vs TC-SP-027 | `check_snapshot_rate.py` `deployment-unverified` | **Cannot verify from the repo**. TEST-CASES says the fix stays pending until redeploy. |
| AC-9 | The aggregator does not filter the catalogue on `active` again (regression guard). | SP-80 | `check_snapshot_rate.py` `deactivated-rate-dropped` | **Pass** |

## Notes on the branch and the ticket

- The request named the branch `feature/SP-75-Re-aggregate-a-deactivated-shift-type-at its-snapshot-rate`.
  The branch that exists is `feature/SP-75-snapshot-rate`. This pack was written on the existing branch.
- The ticket's proposed fix reads the rate from the summary snapshot. The implementation reads the
  live catalogue first and uses the snapshot only when the row is gone. That covers AC-1 and AC-3,
  and it does not cover AC-4. A fix for AC-4 needs a decision on whether a rate change and a
  deactivation are one case.
- Geetha's question (AC-5) has no answer recorded in the ticket. Note the question remains open.

## How to re-check

```bash
node analytics/SP-75-snapshot-rate/scenarios.mjs
node --test analytics/SP-75-snapshot-rate/tests/snapshot-rate.test.mjs
python analytics/SP-75-snapshot-rate/check_snapshot_rate.py
python -m pytest analytics/SP-75-snapshot-rate/tests -q
```

The node tests use the repo's offline loader and in-memory GlideRecord. Nothing contacts the instance.

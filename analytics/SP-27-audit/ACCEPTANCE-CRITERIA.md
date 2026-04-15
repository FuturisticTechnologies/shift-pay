# SP-27 acceptance criteria — data analyst view

Source: Jira **SP-27** *Write an audit row per correction* (futuristic.atlassian.net,
project SP, status Done). The Jira description: *the audit table carries user,
date, previous_shift, new_shift, reason, changed_by and changed_on. The employee's
own comment on the day is left alone.* The parent is SP-25 *Manager day correction
with mandatory reason*, whose guards are SP-28.

Each criterion is checked two ways: an offline test proves the widget does it at
write time, and where an export can show it, the analyst checker proves it on the
data.

| ID | Criterion | Widget test (`manager-correction-audit.test.mjs`) | Analyst check (`audit_quality.py`) |
|---|---|---|---|
| AC-1 | Every successful correction writes exactly one audit row | `AC-1/AC-2: a successful correction writes exactly one audit row with every field` | `duplicate` finding if a row repeats user + date + changed_on |
| AC-2 | The row carries user, date, previous_shift, new_shift, reason, changed_by, changed_on | same test; `AC-2: the reason is stored trimmed`; `AC-2: clearing a day records an empty new_shift` | `missing-field` for user, date, changed_by, changed_on, reason; `bad-date`; `bad-timestamp` |
| AC-3 | The employee's own `u_comment` on the day is left untouched | `AC-3: the employee's own u_comment on the day is left untouched` | not visible in the audit table (the comment lives on the day row); verified by the widget test only |
| AC-4 | A refused correction writes no audit row and changes no day | `AC-4/AC-5` (no reason), `AC-6` (approved, rejected), `AC-7` (non-reportee), `AC-8` (not allowed), `AC-4` (no change) | every row in the export is a successful write, so a row with `no-change` is a finding |
| AC-5 | The reason is mandatory | `AC-4/AC-5: a correction without a reason is refused and audits nothing` | `missing-field` for `reason` |
| AC-6 | Only a submitted month may be corrected | `AC-6: an approved month is refused…`; `AC-6: a rejected month is refused…` | not visible in the audit table; verified by the widget test only |
| AC-7 | A manager may correct only a direct reportee | `AC-7: a manager cannot correct a non-reportee…` | not visible in the audit table; verified by the widget test only |
| AC-8 | The new shift must be one the employee could have logged that day | `AC-8: a shift the employee could not have logged on that date is refused` | not checkable from the audit table without the catalogue; verified by the widget test only |
| AC-9 | The employee's calendar detail shows each correction with its reason and the manager | `AC-9: loadDetail lists the correction with its reason and the manager` | the `Corrections by manager` and `Most common reasons` sections of the report |

## Definition of done for the analyst

1. `node --test "testing/unit/*.test.mjs"` — the AC-1 to AC-9 tests pass.
2. `python -m pytest tests/test_audit_quality.py` passes.
3. An export of the audit table runs through `audit_quality.py` with **0 rows
   with findings** for the period being reported.
4. Any finding is either fixed at source or written down as a known exception
   with the row's `sys_id` before the period is signed off.

## Out of scope here

- Rewriting any audit row. The checker only reads.
- Table ACLs. The app is a POC run as `admin`; no ACL is written (CLAUDE.md, Scope).
- The `copyPreviousMonth` test in `calendar-server.test.mjs`, which already fails
  on this branch and is not part of SP-27.

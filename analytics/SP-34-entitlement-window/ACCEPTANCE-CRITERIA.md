# SP-34 acceptance criteria — data analyst view

Source: Jira **SP-34** *Seven weekday entitlement window* (futuristic.atlassian.net,
project SP, status Done, label `co`). The Jira description: *the window counts
weekdays not calendar days; the consuming shift is only selectable on a weekday
inside an unconsumed window.* The comment on SP-34 gives the reason: *a window
that expires over a long weekend defeats the purpose of the entitlement.* The
parent is SP-32 *Extract ShiftPayEntitlements with the CO lifecycle*.

Each criterion is checked two ways: an offline test proves the Script Include does
it, and where an export can show it, the analyst checker proves it on the data.

| ID | Criterion | Offline test (`entitlement-window.test.mjs`) | Analyst check (`window_check.py`) |
|---|---|---|---|
| AC-1 | A grant opens a window of seven weekdays after the OC date | `SP-34 AC-1 / AC-2`: Friday grant ends Tue 13 Oct; Monday grant ends Wed 14 Oct; year-end grant ends Fri 8 Jan 2027; the grant row links to its OC entry | `wrong-window-length` when the stored end is not seven weekdays after `oc_date` |
| AC-2 | Weekends are not counted; a window spans a long weekend intact | `a Thursday grant over a long weekend skips the weekend, not the window` (ends Mon 19 Oct, not Thu 15 Oct) | `calendar-day-window` names the exact defect: the end is seven calendar days after the grant |
| AC-3 | The window is open strictly after the OC date, through its last day | `the OC day itself is never covered`; `the last day of the window is still covered`; `the day after the window is not covered`; a disabled entitlement reports nothing open | `co-not-after-oc`; `co-after-window`; `co-on-weekend`; a CO on the last day is accepted |
| AC-4 | A CO reserves only a window that covers its date | `a CO outside every window is refused with the calendar wording`; `a CO on the grant day itself is refused` | the reservation itself is not in the table; a CO outside its window shows as `co-after-window` |
| AC-5 | When several windows are open, the earliest is spent first | `two open windows: the one granted first is reserved` | not visible in the table; verified by the offline test only |
| AC-6 | A consumed window is no longer open | `a window already consumed by a CO is excluded from the open set`; `consuming a window stamps the CO entry and date on it` | `open` vs `consumed` counts; `half-linked` when a consumption lacks its entry or date |

## Also checked (data hygiene, not a Jira criterion)

- `missing-field` for `u_user`, `bad-date` for any malformed date.
- `duplicate-window`: the same employee granted on the same date twice.

## Known gap, recorded not hidden

**Public holidays count as weekdays.** `_nthWeekdayAfter` skips Saturdays and
Sundays only. SP-34 says *weekdays*, and the code does what the ticket says. If the
business means working days, a window over a bank holiday runs one day short of
what staff may expect. Both the code and the checker agree, so the checker cannot
see it. It needs a decision from the business owner, not a code change in this pack.

## Definition of done for the analyst

1. `node --test testing/unit/entitlement-window.test.mjs` passes (16 tests).
2. `python -m pytest tests/test_entitlement_window.py` passes (29 tests).
3. An export of the entitlement table runs through `window_check.py` with
   **0 rows with findings** for the period being reported.
4. Any finding is fixed at source, or written down with its `sys_id` before sign-off.

## Out of scope here

- Rewriting any entitlement row. The checker only reads.
- The three-phase day-change ordering (SP-35) and the CO-selection guard in the
  calendar (covered by `calendar-rules.test.mjs`).
- Table ACLs (POC, run as `admin`; CLAUDE.md, Scope).

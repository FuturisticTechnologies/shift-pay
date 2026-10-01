# SP-138 — Audit trail view for administrators: acceptance criteria (data analyst view)

Jira status: **In Progress** (snapshot 2026-12-04). Parent: SP-109 (ShiftPay administration and configuration,
To Do). Requirements: `BRD-ShiftPay.md` AC-8 (audit) and OBJ-4. The ticket asks for approvals, rejections,
day corrections and exports to be traceable from one read-only screen.

Each criterion is tagged with its source and what the app has today (`audit_sources.py`), and with the rule
the view's data must follow (`audit_trail_contract.py`, tests in `tests/`).

## Sources

| ID | Trail | Source in the app | State today |
|---|---|---|---|
| SR-1 | Day corrections | `x_1995110_shift_0_shift_day_change`, one row per correction, written by the manager widget. | **Complete.** Writes user, date, previous and new shift, reason, changed by, changed on. Read back ordered by time. |
| SR-2 | Approvals and rejections | None. The decision lives on the timesheet row. | **Missing.** No approval log exists. |
| SR-3 | Exports | `x_1995110_shift_0_export_run` (SP-126). | **Missing.** The table is named but no code creates or writes it. |
| SR-4 | The read-only screen | None. | **Missing.** Its role check is still to build. |

## Approvals and rejections (SR-2)

| ID | Criterion | State today |
|---|---|---|
| AP-1 | Every approval and rejection is kept, even after the employee resubmits. | **Not met.** `submitMonth` clears `approver`, `actioned_on` and `manager_comment` on resubmission, so an earlier rejection is gone from the timesheet row. Nothing else keeps it. |
| AP-2 | A rejection shows the manager's comment. | Contract: a rejection with no comment is refused. The source has the comment, but only while it stands (AP-1). |
| AP-3 | The ticket's dependency for this (SP-81) provides approval history. | **Wrong citation.** SP-81 is "Export an approved month to a payroll handoff file" (Done). It does not keep approval history. |

## Day corrections (SR-1)

| ID | Criterion | State today |
|---|---|---|
| DC-1 | Each correction shows who changed which day, from what to what, and why. | **Met in the source.** All seven fields are written. |
| DC-2 | A correction without a reason is never shown as a valid entry. | Contract refuses it. The manager widget also refuses it at write time. |
| DC-3 | A cleared day (blank new shift) and a day logged from empty (blank previous shift) are valid. | Contract allows both; only the reason is mandatory. |
| DC-4 | Corrections read in time order, newest first. | **Met.** `orderByDesc('changed_on')`. |

## Exports (SR-3)

| ID | Criterion | State today |
|---|---|---|
| EX-1 | Each export run appears with its month, outcome and attached record. | **Not met.** The run log (SP-126) is To Do. |
| EX-2 | The outcome is one of the notifier's five outcomes. | Contract enforces it. |
| EX-3 | An export is not tied to an employee, so a user filter leaves it out. | Contract, by design. The admin view should say so. |

## The screen (SR-4)

| ID | Criterion | State today |
|---|---|---|
| SC-1 | One screen lists all four trails in one time order. | Contract merges them; no screen exists. |
| SC-2 | The screen is read-only. Nothing on it writes. | Contract is read-only by construction (copies its inputs). The screen itself is not built. |
| SC-3 | Only administrators can open it. The check runs on the server, not in the template. | **Not built.** CLAUDE.md: table ACLs are deliberately not written, so the widget's server script must check the role itself. |
| SC-4 | Filters for user and month work across the trails. | Contract's `filter_events`; tested. |

## Ticket evidence

| ID | Observation | Why it matters |
|---|---|---|
| EV-1 | SP-138 cites **SP-81** for approval history. SP-81 is the payroll export. | The approval trail has no ticket. Either a new ticket is needed or the citation is wrong. |
| EV-2 | SP-138 cites the **run log** for exports. The run log is **SP-126** (To Do). | SP-138 cannot finish its export trail until SP-126 is built. |
| EV-3 | The branch `feature/SP-138-Audit-trail` has no SP-138 commits. Its tip equals HEAD. | No work is committed. |
| EV-4 | The requested branch name `feature/SP-138-Audit-trail-view-for-administrators` does not exist. | The pack uses `feature/SP-138-Audit-trail`. |

## Open questions

1. Where should approval history live: a new approval log table, or an append-only record written on each
   decision? The simplest fix is to stop clearing the decision on resubmission and write a row instead.
2. Is there a ticket for approval history? SP-81 is not it. Without one, SR-2 has no owner.
3. Who counts as an administrator? The ticket says "administrators", and the app has no role for it. The
   manager widget uses the manager field; the check needs a defined role (for example `admin`).
4. Should the export trail wait for SP-126, or should SP-138 show the notifier's events in the meantime?

## What this pack does not prove

- It does not build the screen or its role check.
- It does not prove that approvals are kept, because they are not. It shows the gap.
- It does not read the instance's audit tables. Confirming the day-change rows on the instance is the next step.

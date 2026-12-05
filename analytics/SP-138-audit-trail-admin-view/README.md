# SP-138 — Audit trail view for administrators: analyst pack

Data-analyst pack for SP-138 (AC-8, OBJ-4). The ticket is In Progress, and the view it describes does not
exist yet. This pack does three things:

1. **Checks each trail's source in the repo**: day corrections (complete), approvals (no log, and resubmission
   erases the decision), exports (no run log yet), and whether an audit view exists (`audit_sources.py`).
2. **States the event contract** for one read-only trail: one shape for approvals, rejections, corrections and
   exports, validation rules from the code and BRD, time-ordered merge, and filters (`audit_trail_contract.py`).
3. **Checks the ticket's dependency citations** against the tickets they name.

It does not call Jira, the instance or GitHub, and it changes no application code.

## Files

| Path | Purpose |
|---|---|
| `ACCEPTANCE-CRITERIA.md` | Criteria per trail, the screen, ticket evidence, open questions. |
| `audit_sources.py` | Repo check: correction fields, approval log, resubmission erasure, export run log, view. |
| `audit_trail_contract.py` | Event contract: validation, read-only merge, filters. Self-check on the sample. |
| `sample/events-sample.json` | Six invented events across the four kinds, one deliberately incomplete correction. |
| `sample/jira-SP-138.json` | Ticket snapshot, its references, and the branch state (2026-12-04). |
| `tests/test_audit_trail.py` | 38 tests: event rules, merge and filters, the real repo, synthetic repos. |

## Run it

From the repo root:

```
python analytics/SP-138-audit-trail-admin-view/audit_sources.py
python analytics/SP-138-audit-trail-admin-view/audit_trail_contract.py
python -m pytest analytics/SP-138-audit-trail-admin-view/tests -q
python -m flake8 analytics/SP-138-audit-trail-admin-view --select=E9,F63,F7,F82
```

Expected: the source check exits 1 with five items. The contract self-check reports one rejected row (COR-002,
a correction with no reason) and exits 1. The tests pass (38). flake8 is clean.

## What the findings mean

- **Approvals have no log.** The decision is stored only on the timesheet row.
- **Resubmission erases the decision.** An employee's resubmission clears the approver, the date and the comment.
- **Exports have no log.** SP-126 must create the run table first.
- **SP-81 is cited for approval history,** but it is the payroll export.
- **The view is not built.** Informational: it is the ticket's work, not a defect.

## Limits

- The sample events are invented. Real rows come from the instance.
- The source check is text search over app code, so a log written under a name the patterns do not match would be
  missed. `approval-log-absent` is a question for the owner.
- The contract is a reference for the view's data, not the view. Its role check and read-only screen are still
  to build.

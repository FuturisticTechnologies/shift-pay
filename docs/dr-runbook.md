# Disaster recovery runbook

## Targets

| Measure | Target | Source |
|---|---|---|
| RPO (data that may be lost) | 24 hours | `deploy/dr/targets.json` |
| RTO (time to restore) | 4 hours | `deploy/dr/targets.json` |

Targets change only with sign-off from the service owner.

## Drill

1. Restore a non-production instance to a chosen point in time.
2. Take a snapshot of the restored instance and compare it with the snapshot from before the drill.
3. Run `node tools/dr/drill.mjs before.json after.json restore.json`. It fails on any differing table or missed target.

The tables checked are submissions, approvals, CO entitlements, export runs and CSV attachments.

## When the month's export already ran

If the restore point falls after a month's export, the restored instance will show that export as done
while the payroll system may already hold its lines. Before anyone re-runs the export:

- Check the export run record for the month on the restored instance. Do not re-run it from the restore.
- Confirm no pay lines for that month exist twice in the payroll system. A re-run must not create them (see the guarded re-run action, SP-252).
- Record the restore point and the export run id in the incident, so the reconciliation has a reference.

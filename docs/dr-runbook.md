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

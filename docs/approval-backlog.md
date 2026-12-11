# Approval backlog monitor

Each day in the days before export, `tools/approvals/monitor.mjs` counts the timesheets not yet approved, per manager.

- A manager at or over the threshold (`deploy/approvals/backlog.json`) raises an alert to ops and the ShiftPay Admin.
- A manager who still has pending timesheets after the NF-4 reminder grace period is flagged as having missed the reminder.

The monitor only reads. It never approves, rejects or changes a timesheet.

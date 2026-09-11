# Change control for rates and the catalogue

- A rate or catalogue change on a hosted instance is requested with its before and after values and its effective date.
- It takes effect only after an approver who is not the requester has approved it (`tools/change/approval.mjs`).
- The approver, the approval time, the before and after values (only the fields that changed) and the effective date are recorded.
- If the effective date falls within 5 days either side of the export date, payroll and HR are alerted (`tools/change/alert.mjs`).

The window and the approver rule are in `deploy/change/policy.json`.

# Payroll integration credentials

- The OAuth client for the payroll integration is created with the role in `role.json` and nothing else.
- The client secret is stored in the vault. It is never written to this repository, a ticket or a run log.
- The secret is rotated when the payroll consumer changes hands, and the old client is disabled at the same time.
- Access is reviewed with the quarterly access review (`docs/access-review.md`).

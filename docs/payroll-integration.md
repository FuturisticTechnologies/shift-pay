# Payroll integration guide

Payroll can fetch the monthly CSV through a scoped, read-only API.

1. Create an OAuth client for the payroll integration role (`deploy/payroll-api/role.json`).
2. Store the client secret in your vault. Do not put it in a file, a ticket or a log.
3. Read the export run list and the CSV attachment for the month. Each CSV carries its layout (see `docs/payroll-handoff.md`).
4. The role cannot read submissions, approvals or rates. A request for them is refused.

Any change to the layout or the role is agreed with payroll before it goes live.

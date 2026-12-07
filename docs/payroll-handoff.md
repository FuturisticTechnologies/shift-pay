# Payroll hand-off test

Every night a mock payroll consumer reads the monthly CSV as the payroll system does.

- `deploy/payroll-handoff/layout.json` is the agreed layout: delimiter and header. A change to either is reported.
- The totals in the CSV must equal the export run log total (`tools/payroll/totals.mjs`). Amounts are integer minor units.
- `tools/payroll/mock-consumer.mjs export.csv run-log.json` runs both checks and exits 1 on any problem.

A layout change is a breaking change for payroll. Agree it with payroll before the export changes.

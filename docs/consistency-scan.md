# Nightly consistency scan

The scan (`tools/consistency/scan.mjs`) reports impossible states in the timesheet lifecycle:

- an approved timesheet with no approval record;
- a rejection with no comment;
- a locked month with gaps in its days;
- a CO entry with no entitlement for that employee on that date;
- an exported timesheet missing from the export run log.

Each finding carries a link to its record. The scan never fixes anything. Someone reviews each finding and decides.

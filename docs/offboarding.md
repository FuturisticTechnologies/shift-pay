# Off-boarding a customer

Use this when a customer leaves. Data is archived before anything is removed.

1. Build the plan from `deploy/offboard/inventory.json`: `offboardPlan` in `tools/offboard/plan.mjs`. It refuses an inventory that is missing a category.
2. Archive every table flagged `archive` in the inventory, with its CSV attachments.
3. Check the archive: each table's archived count must match the live count (`tools/offboard/archive-check.mjs`).
4. Uninstall ShiftPay.
5. Take a snapshot of jobs, notifications and roles, and run `node tools/offboard/check.mjs snapshot.json`. It fails on any leftover.
6. Confirm no record is left pointing at a removed parent (`orphanRows`).

The procedure is tested against the offline checks in `testing/unit/offboard.test.mjs`.

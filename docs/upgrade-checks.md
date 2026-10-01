# Upgrade checks

## Before upgrading

Run the pre-upgrade check against the customer's records:

    node tools/upgrade/check.mjs pre records.json

It lists the customised ShiftPay records the new version touches (`deploy/upgrade/touched.json`). Review each one before the upgrade: a customised record may be replaced.

## After upgrading

Run the post-upgrade check against the update set:

    node tools/upgrade/check.mjs post update-set.json

It reports each update the upgrade skipped, with guidance. A skipped update kept the customer's own change, so someone has to compare the two versions and merge any fix the customer needs.

Both steps are part of the upgrade notes for each version.

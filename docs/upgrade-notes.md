# Upgrade notes

For each version, run the steps in `docs/upgrade-checks.md` before and after the upgrade.

1. Before: `node tools/upgrade/check.mjs pre records.json` and review every listed record.
2. Upgrade.
3. After: `node tools/upgrade/check.mjs post update-set.json` and review every skipped update.

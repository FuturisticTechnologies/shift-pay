# Hotfix release path

1. Branch `hotfix/<version>` from the release tag the customer is on.
2. The version is the release tag with the PATCH part bumped (`tools/hotfix/version.mjs`).
3. Five gates run as separate jobs in the **hotfix** workflow: lint, ACL and guard tests, CSV validation, the pay-value scan, and the upgrade checks. All five must pass (`tools/hotfix/gates.mjs`). A skipped gate blocks the release.
4. Once every gate passes, the hotfix merges back to `main` automatically.
5. Send the customer notice with the new PATCH version and what it fixes.
6. Deploy to UAT.

Target: commit to UAT in under 2 hours. This is the design target and has not been measured yet.

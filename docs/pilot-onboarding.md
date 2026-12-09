# Pilot onboarding

Target: under half a day per pilot.

1. Copy `deploy/onboard/config.example.json` and fill it in for the customer.
2. Run the dry run: `node tools/onboard/run.mjs <config.json>`. It refuses an incomplete config.
3. Install the stated version and apply the customer's config file by hand (applying is not automated yet).
4. Map the roles to the customer's groups. Any unmapped role stops the onboarding.
5. Run the post-install validation and the ATF smoke test.
6. Work through `deploy/onboard/checklist.md` and get both signatures.

The **onboard** workflow runs the dry run on demand and keeps the plan as an artifact.

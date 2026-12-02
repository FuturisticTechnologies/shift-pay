# Runbook: AppCheck and Certification Self-Test (SP-97)

This closes criterion 4 of SP-97, which CI cannot run. Run it on the
release instance, not on a developer instance, and attach the report to the
SP-97 ticket.

## Before you start

- The branch to test is merged to `main` and passes the `scope` and `gitleaks` checks.
- Confirm the instance has the same ShiftPay build as `main`. Record the commit SHA.
- Use the `shiftpay-admin` profile. Do not use the retired `reyantech` account.

## Steps

1. Note the date, instance URL, build (commit SHA) and the person running the test.
2. Open the Self-Test or AppCheck area of the instance. The exact menu depends on
   your release, so follow the current ServiceNow documentation for your version.
3. Run the scan for the `x_1995110_shift_0` application.
4. Export the report as PDF or CSV.
5. Record each finding in the table below. A finding is either fixed, accepted with
   a written reason, or open.

## Results

| Date | Instance | Commit | Run by | Passed | Failed | Accepted | Report link |
|------|----------|--------|--------|--------|--------|----------|-------------|
|      |          |        |        |        |        |          |             |

## Rules for accepted findings

- Each accepted finding needs a reason and the name of the person who accepted it.
- A finding in Global or another application's code is not a ShiftPay fix. Record it
  and raise it with the platform owner.
- Re-run the scan after every fix. Do not carry an old result forward.

## After the run

- Update the table in `docs/store-certification.md` for criterion 4.
- Attach the report to SP-97 in Jira. Do not put the report in this repository, because it
  may name instance details.

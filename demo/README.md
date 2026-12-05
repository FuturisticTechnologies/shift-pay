# ShiftPay demo instance

A demo instance runs the latest release with neutral demo data and one demo user per
role. Every night it is reset to a clean baseline, so a prospect always starts from a
known state.

## Setup, once

1. **Create the instance** from the latest release. Record its host, for example
   `demo-shiftpay.service-now.com`.
2. **Mark it as a demo.** Create system property `x_1995110_shift_0.demo_instance` with
   value `true` in the application scope. The reset refuses to run without it.
3. **Create the demo users** in `demo/baseline/users.json`: `demo.employee`,
   `demo.manager` and `demo.admin`. Give them the roles listed there.
4. **Set the repository settings**:
   - Variables: `SHIFTPAY_DEMO_BASE_URL` (the demo URL), `SHIFTPAY_DEMO_HOST` (the host alone).
   - Secrets: `SHIFTPAY_DEMO_USER` and `SHIFTPAY_DEMO_PASSWORD`, for a reset account
     with write access to the ShiftPay tables and `sys_properties`.

## What the nightly reset does

`demo-reset.yml` runs `tools/demo/reset-demo.mjs` at 02:00 UTC. It:

1. Checks that the instance is marked as a demo and that its host equals `SHIFTPAY_DEMO_HOST`.
   If either check fails, it changes nothing.
2. Deletes every row from the transactional tables: submissions, monthly timesheets,
   summaries, CO entitlements and day changes.
3. Writes the values in `demo/baseline/properties.json` back to the instance.

It never touches the shift type catalogue, user records or any other property.

## Manual checks, not automated

These settings live on the platform, not in this repo, and the reset does not change
them. Check them on the demo instance after setup and again after any platform upgrade.
Record the exact names and values you find here, once verified.

- **Outbound email is off.** Turn off outbound email on the instance, or route it to
  a sink that nothing reads. The demo users use `example.invalid` addresses, so even
  a mail that goes out cannot reach a real person.
- **The export target is not real.** Remove, or disable, any scheduled export transfer
  that points at a real payroll or HR system. Reports on the demo can still be
  produced, but no file should leave the instance.
- **SIEM forwarding is off.** `demo/baseline/properties.json` sets
  `x_1995110_shift_0.siem_endpoint` to blank. The forwarder then reports the endpoint
  as not set on each run. Turn off its scheduled job on the demo instance, so that
  this does not raise alerts.

## Known limits

- The reset clears the data tables, so any demo shift a prospect logs is gone by
  morning. That is the point, but tell prospects.
- Users are created once, in setup. A reset does not recreate a user that was deleted.
- The reset does not redeploy the app. "Latest release" means the demo is upgraded
  through the normal release process.

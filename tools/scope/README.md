# Scope checks (SP-97)

ShiftPay must stay inside its own application scope (`x_1995110_shift_0`).
These two scripts run in CI on every pull request and on `main`
(`.github/workflows/scope-check.yml`). Both need Node 20 and no packages.

## check-scope.mjs

Finds every table that deployed code queries with `GlideRecord`,
`GlideRecordSecure` or `GlideAggregate`, and fails the build unless the table is:

1. in the ShiftPay scope (name starts with `x_1995110_shift_0_`), or
2. listed in `cross-scope-allowlist.json` with a justification.

It also fails if an allowlist entry is not used by any code, so the list cannot go stale.

Scanned: `Script Includes/*.js` and each widget's `widget.server-script.js`.
One-time scripts are not scanned on purpose: they run once in Global and are retired.

## check-hardcoded-ids.mjs

Fails if deployed source contains a 32-character hex string, which is how a
sys_id from one instance ends up in code that must work on another.
Put instance-specific values in system properties instead.

## Adding a cross-scope table

1. Confirm the table is really needed, and that no ShiftPay table can hold the data instead.
2. Add an entry to `cross-scope-allowlist.json` with:
   - `table`: the table name
   - `used_by`: the files or folders that query it
   - `access`: `read` or `write`
   - `justification`: why it is needed, in one or two sentences
3. Run both scripts locally:

   ```powershell
   node tools/scope/check-scope.mjs
   node tools/scope/check-hardcoded-ids.mjs
   ```

4. Changes to this folder need review from `@FuturisticTechnologies/shiftpay-reviewers`
   (see `.github/CODEOWNERS`).

## Current allowlist

| Table | Access | Why |
|-------|--------|-----|
| `sys_user` | read | Names and first-name greeting. ShiftPay keeps no copy of user data. |
| `cmn_schedule` | read | Holiday schedule. Its sys_id is in the `x_shiftpay.holiday_schedule` property. |
| `cmn_schedule_span` | read | Holiday dates for `cmn_schedule`. |

These checks prove the code's table references. They do not prove what the
instance allows. The AppCheck and Store self-test results are in
`docs/store-certification.md`.

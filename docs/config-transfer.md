# Configuration export and import

`tools/config-transfer/cli.mjs` moves ShiftPay configuration between instances as one file: the
shift catalogue, holiday schedules, properties and export settings.

## Never included

Transactional data: submissions, monthly summaries, locks, CO entitlements and the day-change
audit. A bundle that names one of these tables is refused, both when it is built and when it is
checked on import.

## Export

`node tools/config-transfer/cli.mjs export bundle.json`, with `SHIFTPAY_BASE_URL`,
`SHIFTPAY_USER` and `SHIFTPAY_PASSWORD` set for the source instance.

## Import

1. Run `import bundle.json` to validate the bundle and print the change preview. Nothing changes.
2. Read the preview: rows added, changed and removed per table, and properties that change.
3. Only then run with `--apply`.

Status: `--apply` does not write to the instance yet. The preview and validation are complete. The
write step is a manual change on the target instance until it is built.

## Secrets

Properties whose names or values look like passwords, secrets or tokens are refused, so a bundle
cannot carry credentials.

## Checks on import

A bundle must carry the schema version this tool writes. An older or newer bundle is refused
rather than guessed at.

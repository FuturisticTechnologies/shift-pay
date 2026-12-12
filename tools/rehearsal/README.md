# Release dress rehearsal

Before each go-live, the full release steps run on a masked production-like clone. A
go-live is allowed only after a passed rehearsal of the same version, no more than 14 days
old.

## Steps

`deploy/rehearsal/steps.json` lists the steps in order: install, config, smoke, ATF and an
export dry run. Each step has a command. A step with `null` is not configured, and it
fails, so an unconfigured environment can never produce a pass.

## Running it

Run the **release-rehearsal** workflow with the version. The record lands in
`rehearsal-out/record.json` and is kept as an artifact. The record holds the version, each
step's status and time, and any error. A failed step stops the run, and the steps after it
are marked `not_run`.

## Go-live check

```js
import { canGoLive } from './gate.mjs';
canGoLive(records, '1.4.0'); // { ok, reason }
```

## Outside this repo

The masked clone itself is made by the platform team's masking process, not by this code.
Its secrets live in the `rehearsal` environment. Until steps are configured in
`steps.json`, every rehearsal fails by design.

# Hardening baseline for hosted instances

The baseline in `deploy/hardening/baseline.json` covers session timeouts, the admin IP allowlist, attachment size and file types, and script sandboxing.

- A weekly check reports any setting that differs from the baseline (`tools/hardening/drift.mjs`).
- A difference that is needed is recorded as an exception with a reason and the approver (`tools/hardening/exceptions.mjs`). An exception without an approver is refused.
- Anything else is reported in the weekly drift report (`tools/hardening/report.mjs`).

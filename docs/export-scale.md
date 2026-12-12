# Large-organisation export: limits and splitting

Tested against a 5,000-employee dataset. Recorded for each run: file size, run time and whether it hit the attachment limit or the timeout.

- The attachment limit (10 MB) and the timeout (600 seconds) are in `deploy/export-scale/limits.json`.
- An export over the attachment limit is split into the number of parts `recommend` gives. Each part stays under the limit.
- Any failed run alerts the admin, whether it broke a limit, timed out or errored (`tools/export-scale/alert.mjs`).

Settings needed for a 5,000-employee organisation: raise the attachment limit to fit one month, or enable splitting. Splitting is recommended.

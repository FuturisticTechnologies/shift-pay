# Integrity checksums

- Every payroll CSV has a SHA-256 hash in the run log (`tools/integrity/runlog.mjs`). A later edit changes the hash, so `verify` reports `changed`. A file with no entry reports `not_recorded`.
- The same hash goes on the RITM or HR Case that carries the file.
- Each release package and evidence bundle gets a `SHA256SUMS` manifest (`tools/integrity/cli.mjs manifest <file>...`). On a published release the workflow attaches it.

To check a file by hand: `sha256sum -c SHA256SUMS`.

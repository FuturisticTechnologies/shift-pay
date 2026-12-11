# Docs as code

- The admin and user guides are Markdown in `docs/guides/`.
- On each release tag, `tools/docs/check.mjs` checks the tag against the package version and that both guides exist. A failure fails the release.
- The build writes version-stamped HTML and PDF and attaches them to the release. They go into the Store evidence bundle.

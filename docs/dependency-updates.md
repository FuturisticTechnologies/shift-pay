# Automated dependency updates

Renovate (`.github/renovate.json`) proposes updates for pipeline images, tools and front-end libraries.

- **Minor and patch** updates are grouped and opened on Monday before 06:00 London time.
- **Major** updates are opened but never auto-merged.
- **Security** fixes are opened at any time and merge as soon as CI passes.
- Nothing merges while CI is failing, security fix or not (`tools/deps/policy.mjs`).
- A security update open longer than **48 hours** is overdue (`tools/deps/overdue.mjs`).

`node tools/deps/check.mjs .github/renovate.json` checks the config against this policy.

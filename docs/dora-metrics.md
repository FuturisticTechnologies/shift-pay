# DORA delivery metrics

Four measures, computed monthly by `tools/dora/monthly.mjs`:

- **Deployment frequency**: deploys per day in the month.
- **Lead time**: median hours from commit to deploy.
- **Change failure rate**: share of deploys that failed.
- **Time to restore**: median hours from an incident opening to its restore.

A measure with nothing to measure in a month is shown as no data, not zero.

The input is `dora-input.json` with `deploys`, `changes` and `incidents`. Commit times come from `git log --format="%H %cI"` (`tools/dora/collect.mjs`); deploy and incident times come from the pipeline and the incident tool.

The figures are reviewed in each team retrospective.

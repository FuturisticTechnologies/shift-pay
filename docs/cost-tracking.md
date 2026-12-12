# Pipeline cost tracking

Every pipeline resource carries the `Project` and `Environment` tags, set once through
`default_tags` in `infra/pipeline/versions.tf`. `tools/cost/tags.mjs` reports any resource
that lacks them.

## Monthly summary

The **cost-summary** workflow turns the tagged cost export into a table by month, project,
environment and currency. Currencies are never added together.

Setup, outside this repo: activate `Project` and `Environment` as cost allocation tags in
the billing console. Until they are active, Cost Explorer cannot split costs by them.

## Savings suggestions

`tools/cost/suggest.mjs` suggests two savings for now: shutting idle self-hosted runners
outside working hours, and adding a lifecycle rule to expire old artifact versions. Each
suggestion gives the usage behind it.

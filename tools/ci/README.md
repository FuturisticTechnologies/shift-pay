# CI stages, caching and ATF suites

## Stages

| Workflow | Job | Runs | Blocks merge |
|---|---|---|---|
| `python-package-conda.yml` | `lint` | flake8 (errors fail; style is warnings only) | yes (errors) |
| `python-package-conda.yml` | `test` | pytest | yes |
| `python-package-conda.yml` | `audit` | pip-audit on the pinned CI requirements | yes |
| `post-deploy-rollback.yml` | `checks` | smoke test, then the fast ATF suite | triggers rollback |
| `atf-nightly.yml` | `full-atf` | smoke test, then the full ATF suite | no, reports only |

The three CI jobs have no dependency on each other and run in parallel. Each stage
is wrapped in `tools/ci/timed.sh`, which writes its duration to the job summary.

## Caching

- pip downloads are cached, keyed on `tools/ci/requirements-ci.txt`. The versions
  there are pinned, so a cached install is the same install.
- The repo has no Dockerfile or container build, so there are no container layers
  to cache. Add layer caching when a container build is introduced.

## Targets

The target is a PR pipeline at least 30% faster, or under 15 minutes. Measure it
from the job summaries of the first ten runs after this change and record the
numbers in the handbook (SP-230). Until then the target is unverified.

## ATF suites

- **Fast suite** (`SHIFTPAY_ATF_FAST_CMD`): run after every deploy, by the rollback
  workflow. A failure here triggers the automatic rollback.
- **Full suite** (`SHIFTPAY_ATF_FULL_CMD`): run nightly. It reports and does not roll back.

Both are set as repository variables, so the suite a command runs is chosen in
settings, not in the workflow files.

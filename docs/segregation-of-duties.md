# Segregation of duties in the release pipeline

- Nobody approves their own pull request. `tools/sod/check.mjs` fails the **segregation-of-duties**
  check when a review by the author is approved.
- Nobody promotes their own release. `checkPromotion` flags a promotion by the author.
- A change to the pipeline definitions (`infra/pipeline/`, `.github/workflows/`, `.github/CODEOWNERS`)
  needs two approvers who are not its author. Branch protection and CODEOWNERS enforce this on GitHub;
  `pipelineChangeNeedsTwo` checks the same rule offline.
- The approval and promotion history exports as CSV with `exportHistory`, for the audit pack.

Setup outside this repo: create the `shiftpay-reviewers` team in the GitHub organisation and require
it on the default branch. Until the team exists, CODEOWNERS ignores the line.

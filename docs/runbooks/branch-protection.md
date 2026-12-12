# Runbook: branch protection for `main` (SP-97)

The scope check and CODEOWNERS only protect `main` if GitHub enforces them.
A workflow file alone does not block a merge. Check these settings after any
change to the repository, and record the date you checked.

## Required settings

Settings → Branches → Branch protection rule for `main`:

1. **Require a pull request before merging**: on.
2. **Require approvals**: at least 1.
3. **Require review from Code Owners**: on. This makes `.github/CODEOWNERS` apply.
4. **Require status checks to pass before merging**: on, with these checks selected:
   - `scope` (from `scope-check.yml`)
   - `gitleaks` (from `secret-scan.yml`)
5. **Require branches to be up to date before merging**: on.
6. **Do not allow bypassing the above settings**: on, including for administrators.
7. **Block force pushes** and **Block deletions**: on.

## Confirm CODEOWNERS

1. Open `.github/CODEOWNERS` and check that each team name exists in the
   `FuturisticTechnologies` organisation. A team that does not exist means
   the rule matches nobody, and reviews are not enforced.
2. Use Insights → Code owners, or open a test pull request that changes
   `Script Includes/` and confirm the request is assigned to the team.

## Check

```powershell
# Requires the GitHub CLI, signed in with an account that can read branch protection
gh api repos/FuturisticTechnologies/shift-pay/branches/main/protection
```

Confirm the response includes `required_status_checks`, `required_pull_request_reviews`
with `require_code_owner_reviews` set to `true`, and `enforce_admins` set to `true`.

## Record

| Date | Checked by | Result | Notes |
|------|-----------|--------|-------|
|      |           |        |       |

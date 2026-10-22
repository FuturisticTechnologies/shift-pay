# Pipeline infrastructure (Terraform)

Terraform for the ShiftPay pipeline's artifact storage, pipeline roles and secret
references. The stack is rebuilt from this folder and nothing else; changes reach
AWS only through a reviewed pull request and a plan/apply run.

## What it manages

| Resource | File | Notes |
|---|---|---|
| Artifact bucket | `storage.tf` | Versioned, AES256, public access blocked, superseded versions expire after `artifact_retention_days`. Has `prevent_destroy`. |
| Bucket and state policies | `access.tf` | TLS-only bucket policy. Pipeline can read and publish artifacts but cannot delete them. |
| Apply role | `runners.tf` | Trusted only for GitHub `main` pushes, via OIDC. Artifact, state and secret-read access. |
| Plan role | `runners.tf` | Trusted only for pull requests. Read-only plus state and lock. No secret values. |
| Secret references | `secrets.tf` | Looks up existing Secrets Manager entries by name. Values never enter code or state. |
| Remote state | `bootstrap/` | S3 bucket and DynamoDB lock table, created once. |

## Before the first apply

1. **OIDC provider.** Confirm the account has `token.actions.githubusercontent.com`
   as an IAM OIDC provider. Create it once if missing. This stack looks it up and
   does not own it.
2. **Bootstrap state.** `cd bootstrap && terraform init && terraform apply`. This keeps
   local state. Do not commit `bootstrap/terraform.tfstate`.
3. **Secrets.** Create each name in `secret_names` (default
   `shift-pay/pipeline/servicenow-atf`) in Secrets Manager. A missing secret fails the plan.
4. **Repository settings** (GitHub, not in code):
   - Variables: `TF_STATE_BUCKET`, `TF_LOCK_TABLE`.
   - Secrets: `PIPELINE_PLAN_ROLE_ARN` (output `plan_role_arn`) and
     `PIPELINE_AWS_ROLE_ARN` (output `pipeline_role_arn`).
   - Environment `pipeline-infra-prod` with **required reviewers**. Apply does not
     run until a reviewer approves.

## Day-to-day flow

1. Open a PR that changes `infra/pipeline/**`. The `plan` job runs `fmt -check`,
   `validate` and `plan` with the read-only role. Review the plan output.
2. Merge to `main`. The `apply` job waits for environment approval, then applies the
   saved plan (`-out=tfplan`), so what was approved is what runs.

## Local runs

Local runs are for reading plans. Apply goes through CI.

```
cd infra/pipeline
cp backend.hcl.example backend.hcl        # fill in if CI values differ
terraform init -backend-config=backend.hcl
terraform fmt -check -recursive
terraform validate
terraform plan -var-file=environments/prod.tfvars
```

`backend.hcl` is gitignored.

## Known limits

- The plan role uses AWS's `ReadOnlyAccess` managed policy, which reads account
  metadata. It cannot read secret values. Narrow it further once the stack's
  real resource list is settled.
- Deleting the artifact bucket or state bucket is blocked by `prevent_destroy`. Remove
  that flag deliberately, and only when decommissioning.

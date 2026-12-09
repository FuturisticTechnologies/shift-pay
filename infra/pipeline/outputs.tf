output "pipeline_role_arn" {
  description = "Role the workflow assumes. Set as the PIPELINE_AWS_ROLE_ARN repository secret."
  value       = aws_iam_role.pipeline.arn
}

output "artifact_bucket" {
  description = "Artifact bucket name for build outputs."
  value       = aws_s3_bucket.artifacts.bucket
}

output "secret_arns" {
  description = "ARNs of the Secrets Manager entries the pipeline may read."
  value       = [for s in data.aws_secretsmanager_secret.pipeline : s.arn]
}

output "plan_role_arn" {
  description = "Read-only role for pull request plans. Set as the PIPELINE_PLAN_ROLE_ARN repository secret."
  value       = aws_iam_role.plan.arn
}

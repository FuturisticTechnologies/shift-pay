# Secrets the pipeline uses, for example the ServiceNow ATF test credentials.
# Only references are made here: each secret is created and populated outside
# Terraform, so its value never reaches code, plan output or state.
# A missing secret fails the plan, which is the intended signal.

data "aws_secretsmanager_secret" "pipeline" {
  for_each = toset(var.secret_names)

  name = each.value
}

data "aws_iam_policy_document" "pipeline_secrets" {
  statement {
    sid       = "ReadPipelineSecrets"
    actions   = ["secretsmanager:GetSecretValue", "secretsmanager:DescribeSecret"]
    resources = [for s in data.aws_secretsmanager_secret.pipeline : s.arn]
  }
}

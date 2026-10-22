# The role the GitHub Actions runners assume. Trust is federated through GitHub's
# OIDC provider, so no access keys exist to leak or rotate.
#
# The OIDC provider is account-wide and is created once per account before this
# stack is first applied (see README.md). It is looked up here, not created,
# so this stack never fights another stack for ownership of it.

data "aws_iam_openid_connect_provider" "github" {
  url = "https://token.actions.githubusercontent.com"
}

data "aws_iam_policy_document" "pipeline_trust" {
  statement {
    sid     = "AssumeFromMainBranch"
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [data.aws_iam_openid_connect_provider.github.arn]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:${var.github_repository}:ref:refs/heads/main"]
    }
  }
}

resource "aws_iam_role" "pipeline" {
  name                 = "${var.project}-pipeline-${var.environment}"
  assume_role_policy   = data.aws_iam_policy_document.pipeline_trust.json
  max_session_duration = 3600
}

data "aws_iam_policy_document" "pipeline" {
  source_policy_documents = [
    data.aws_iam_policy_document.pipeline_artifacts.json,
    data.aws_iam_policy_document.pipeline_state.json,
    data.aws_iam_policy_document.pipeline_secrets.json,
  ]
}

resource "aws_iam_role_policy" "pipeline" {
  name   = "artifacts-and-state"
  role   = aws_iam_role.pipeline.id
  policy = data.aws_iam_policy_document.pipeline.json
}

# Plan role for pull requests. Pull request code is untrusted until reviewed, so
# this role can read infrastructure metadata and the state, but it cannot read
# secret values and it cannot change anything. Only the main-branch role applies.
data "aws_iam_policy_document" "plan_trust" {
  statement {
    sid     = "AssumeFromPullRequests"
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [data.aws_iam_openid_connect_provider.github.arn]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:${var.github_repository}:pull_request"]
    }
  }
}

resource "aws_iam_role" "plan" {
  name                 = "${var.project}-pipeline-plan-${var.environment}"
  assume_role_policy   = data.aws_iam_policy_document.plan_trust.json
  max_session_duration = 3600
}

resource "aws_iam_role_policy_attachment" "plan_read_only" {
  role       = aws_iam_role.plan.name
  policy_arn = "arn:aws:iam::aws:policy/ReadOnlyAccess"
}

resource "aws_iam_role_policy" "plan_state" {
  name   = "state-and-lock"
  role   = aws_iam_role.plan.id
  policy = data.aws_iam_policy_document.pipeline_state.json
}

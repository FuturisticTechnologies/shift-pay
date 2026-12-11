# One-time bootstrap for the remote state that the rest of infra/pipeline uses.
# It keeps local state on purpose: the bucket and lock table cannot store the
# state of the code that creates them. Run once per account, then never again.
#
#   cd infra/pipeline/bootstrap
#   terraform init
#   terraform apply -var "aws_region=eu-west-2"

terraform {
  required_version = ">= 1.6.0, < 2.0.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

variable "aws_region" {
  description = "Region for the state bucket and lock table. Must match backend.hcl."
  type        = string
  default     = "eu-west-2"
}

variable "state_bucket_name" {
  description = "Name of the Terraform state bucket. Globally unique, so change it if taken."
  type        = string
  default     = "shift-pay-pipeline-tfstate"
}

variable "lock_table_name" {
  description = "Name of the DynamoDB table that holds Terraform state locks."
  type        = string
  default     = "shift-pay-pipeline-tflock"
}

provider "aws" {
  region = var.aws_region
}

resource "aws_s3_bucket" "tfstate" {
  bucket = var.state_bucket_name

  # Protect the state of every pipeline resource from accidental destruction.
  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_versioning" "tfstate" {
  bucket = aws_s3_bucket.tfstate.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "tfstate" {
  bucket = aws_s3_bucket.tfstate.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "tfstate" {
  bucket = aws_s3_bucket.tfstate.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_dynamodb_table" "tflock" {
  name         = var.lock_table_name
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "LockID"

  attribute {
    name = "LockID"
    type = "S"
  }

  lifecycle {
    prevent_destroy = true
  }
}

output "state_bucket" {
  value = aws_s3_bucket.tfstate.bucket
}

output "lock_table" {
  value = aws_dynamodb_table.tflock.name
}

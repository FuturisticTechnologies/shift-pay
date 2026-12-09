variable "aws_region" {
  description = "AWS region for the pipeline resources."
  type        = string
  default     = "eu-west-2"
}

variable "environment" {
  description = "Environment this stack manages."
  type        = string
  default     = "prod"

  validation {
    condition     = contains(["dev", "test", "prod"], var.environment)
    error_message = "environment must be one of dev, test or prod."
  }
}

variable "project" {
  description = "Project name used in resource names and tags."
  type        = string
  default     = "shift-pay"
}

variable "github_repository" {
  description = "GitHub repository (owner/name) allowed to assume the pipeline role."
  type        = string
  default     = "FuturisticTechnologies/shift-pay"
}

variable "state_bucket_name" {
  description = "State bucket created by bootstrap/. Read here only to scope IAM access to it."
  type        = string
  default     = "shift-pay-pipeline-tfstate"
}

variable "lock_table_name" {
  description = "Lock table created by bootstrap/. Read here only to scope IAM access to it."
  type        = string
  default     = "shift-pay-pipeline-tflock"
}

variable "artifact_retention_days" {
  description = "Days to keep superseded artifact versions before they expire."
  type        = number
  default     = 90

  validation {
    condition     = var.artifact_retention_days >= 1 && var.artifact_retention_days <= 3650
    error_message = "artifact_retention_days must be between 1 and 3650."
  }
}

variable "secret_names" {
  description = "Secrets Manager names the pipeline reads. Referenced by name only; values are never in code or state."
  type        = list(string)
  default     = ["shift-pay/pipeline/servicenow-atf"]

  validation {
    condition     = length(var.secret_names) > 0
    error_message = "At least one secret name is required."
  }
}

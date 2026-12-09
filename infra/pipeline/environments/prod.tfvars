# Non-secret settings for the production pipeline stack.
# Used as: terraform plan -var-file=environments/prod.tfvars

aws_region              = "eu-west-2"
environment             = "prod"
project                 = "shift-pay"
github_repository       = "FuturisticTechnologies/shift-pay"
state_bucket_name       = "shift-pay-pipeline-tfstate"
lock_table_name         = "shift-pay-pipeline-tflock"
artifact_retention_days = 90
secret_names            = ["shift-pay/pipeline/servicenow-atf"]

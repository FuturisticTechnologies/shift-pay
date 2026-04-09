# Read-only access to the ShiftPay secret (SP-99). Nothing else in Vault.
path "secret/data/shiftpay" {
  capabilities = ["read"]
}

path "secret/metadata/shiftpay" {
  capabilities = ["read"]
}
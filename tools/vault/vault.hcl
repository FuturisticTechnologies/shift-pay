# Vault server config for the local ShiftPay instance (SP-99).
# Used by docker-compose.yml. Change tls_disable to 0 and add a cert before
# the server is reachable from any other machine.

storage "file" {
  path = "/vault/file"
}

listener "tcp" {
  address     = "0.0.0.0:8200"
  tls_disable = 1
}

api_addr     = "http://127.0.0.1:8200"
ui           = true
disable_mlock = true

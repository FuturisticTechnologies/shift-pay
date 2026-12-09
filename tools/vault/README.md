# Local secret management (SP-99)

Secrets for ShiftPay live in a self-hosted HashiCorp Vault, not in the repo or
in `.env` files committed to git. The repo holds only the setup and the loader.

## 1. Start Vault

```bash
docker compose -f tools/vault/docker-compose.yml up -d
export VAULT_ADDR=http://127.0.0.1:8200
vault operator init -key-shares=1 -key-threshold=1   # first run only: keep the output private
vault operator unseal <unseal-key>                    # after each restart
```

Store the unseal key and the root token somewhere outside the repo, such as a
password manager. Never paste them into a file under this folder.

## 2. Enable the secret engine and store the values

```bash
vault secrets enable -path=secret kv-v2
```

Write each value from a file so it stays out of shell history:

```bash
vault kv put secret/shiftpay SN_USER=@sn_user.txt SN_PASSWORD=@sn_password.txt JWT_SECRET=@jwt_secret.txt
```

Delete the `.txt` files after `kv put` succeeds. They are not gitignored, so
do not leave them in the repo.

## 3. Write the local .env

```bash
export VAULT_TOKEN=<your token>
bash tools/vault/load-env.sh
```

This writes `.env` at the repo root. The file is gitignored.

## What the repo must never contain

- Passwords, API tokens, JWT signing keys or connection strings in any tracked file.
- Local `.env` files, `connection.txt` contents, or the `.auth/` token store.
- Build output (`disbursal-api/target/`), which is now ignored.

The CI workflow `.github/workflows/secret-scan.yml` runs gitleaks over the
full history on every push and pull request. A finding fails the build.

# Admin access check

`deploy/access/policy.json` is the admin sign-in policy. `evaluate.mjs` checks a snapshot
of the admin accounts against it.

## Running it

```
node tools/access/evaluate.mjs admin-access-snapshot.json deploy/access/policy.json
```

The command prints one JSON line per finding and exits 1 if there is any. The snapshot is
a JSON file with `admins` (each with `user_name`, `sso`, `mfa`, `local_password_enabled`),
`vault_entries` (the account names held in the vault) and `break_glass_logins` (each with
`at`).

## What it checks

- Admin accounts other than break-glass signed in with SSO and MFA.
- No local password on an admin account, except break-glass.
- Break-glass has its password in the vault.
- Any break-glass sign-in is reported at high severity.

The snapshot export from the instance is not built yet, so the daily workflow has no
data until it is. See `docs/admin-access.md`.

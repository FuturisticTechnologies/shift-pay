# House rules and pre-commit hook

ShiftPay source follows a few rules that are cheap to check and expensive to find in
production:

| Rule | Why |
|---|---|
| `no-gs-log` | `gs.log` is not allowed. Use `gs.info` or `gs.warn`, which reach the syslog. |
| `no-gs-print` | `gs.print` is blocked inside a scoped app. |
| `no-hardcoded-sys-id` | A sys_id in source breaks on the next instance. Use a system property or a lookup. |

The rules apply to widget, Script Include and one-time script source. Docs, tests and
tools are not checked. Comment lines are skipped.

## Enable the hook, once per clone

```
git config core.hooksPath .githooks
```

A commit that breaks a rule is blocked, and the output names the file and line.

## Run it by hand

```
node tools/lint/check-staged.mjs          # staged content, what a commit would hold
node tools/lint/check-staged.mjs --all    # every tracked file, what CI runs
```

## Exceptions

`allowlist.json` holds the sanctioned exceptions. Each entry names one file and one rule,
and gives a reason. Add an entry only for a reason you could defend in review.

## ESLint

`eslint.config.mjs` holds the same house rules for editors, plus the ES5 syntax rules for
server scripts. ESLint is not installed or run in CI yet. CI runs the rules above, which
need nothing installed.

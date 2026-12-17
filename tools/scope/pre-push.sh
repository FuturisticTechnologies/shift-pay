#!/bin/sh
# Optional pre-push hook for the SP-97 scope checks.
# Install once, from the repo root (Git Bash):
#   ln -sf ../../tools/scope/pre-push.sh .git/hooks/pre-push
# Blocks the push when either check fails, or when Node is missing.

set -e

if ! command -v node >/dev/null 2>&1; then
  echo "pre-push: Node.js is not installed, so the scope checks cannot run." >&2
  echo "pre-push: install Node 20 or set SKIP_SCOPE_CHECK=1 to push anyway." >&2
  [ "${SKIP_SCOPE_CHECK:-}" = "1" ] || exit 1
  exit 0
fi

if [ "${SKIP_SCOPE_CHECK:-}" = "1" ]; then
  echo "pre-push: SKIP_SCOPE_CHECK=1, skipping scope checks." >&2
  exit 0
fi

node tools/scope/check-scope.mjs
node tools/scope/check-hardcoded-ids.mjs
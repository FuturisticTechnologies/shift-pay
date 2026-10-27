#!/usr/bin/env sh
# Run one CI stage and record how long it took.
#
#   tools/ci/timed.sh "<stage name>" <command> [args...]
#
# The duration goes to stderr and to the job summary (GITHUB_STEP_SUMMARY).
# The command's exit status is passed through, so a failing stage still fails.
set -u
name="$1"; shift
start=$(date +%s)
"$@"
status=$?
secs=$(( $(date +%s) - start ))
line="- ${name}: ${secs}s"
[ "$status" -ne 0 ] && line="${line} (exit ${status})"
echo "$line" >&2
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "$line" >> "$GITHUB_STEP_SUMMARY"
exit "$status"

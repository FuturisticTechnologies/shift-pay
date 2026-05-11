# Runs the SP-97 scope checks locally, the same two that CI runs.
# Usage (from the repo root):
#   powershell -ExecutionPolicy Bypass -File tools\scope\run-scope-checks.ps1
# Exits 0 when both checks pass, 1 when either fails, 2 when Node is missing.

$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $root

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host 'Node.js 20 or later is required. Install it, then run this script again.' -ForegroundColor Red
    exit 2
}

$checks = @(
    'tools/scope/check-scope.mjs',
    'tools/scope/check-hardcoded-ids.mjs'
)

$failed = 0
foreach ($check in $checks) {
    Write-Host "==> node $check" -ForegroundColor Cyan
    & node $check
    if ($LASTEXITCODE -ne 0) {
        Write-Host "FAILED: $check (exit $LASTEXITCODE)" -ForegroundColor Red
        $failed++
    }
}


if ($failed -gt 0) {
    Write-Host "$failed scope check(s) failed. Fix them before you push." -ForegroundColor Red
    exit 1
}
Write-Host 'All scope checks passed.' -ForegroundColor Green
exit 0

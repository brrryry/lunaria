$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
& node (Join-Path $RepoRoot 'scripts\install.mjs') @args
exit $LASTEXITCODE

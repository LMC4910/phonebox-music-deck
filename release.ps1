$ErrorActionPreference = 'Stop'
& "$PSScriptRoot\package.ps1"
$version = (Get-Content "$PSScriptRoot\extension\manifest.json" -Raw | ConvertFrom-Json).version
Get-Content "$PSScriptRoot\dist\$version\SHA256SUMS.txt"

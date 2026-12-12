$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$null = New-Item -ItemType Directory -Path "$PSScriptRoot\build" -Force
& $compiler /nologo /target:winexe /platform:x64 /optimize+ "/out:$PSScriptRoot\build\DeckSend.exe" "$PSScriptRoot\bridge\DeckSend.cs"
if ($LASTEXITCODE) { throw 'Windowless command sender compilation failed' }

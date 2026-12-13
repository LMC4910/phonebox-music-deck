# Run only on an isolated Windows release runner after checking archive hashes.
$ErrorActionPreference = 'Stop'
if (!$env:WINDOWS_PFX_BASE64 -or !$env:WINDOWS_PFX_PASSWORD) {
    throw 'Missing Windows publisher certificate or password.'
}
$tool = Get-ChildItem -Path "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" |
    Sort-Object FullName -Descending | Select-Object -First 1
if (!$tool) { throw 'The Windows SDK signing tool is required.' }
$archive = Get-Item 'dist/*-Windows.zip'
$work = New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP ([guid]::NewGuid()))
$pfx = Join-Path $work.FullName 'publisher.pfx'
$contents = Join-Path $work.FullName 'archive'
Expand-Archive -LiteralPath $archive.FullName -DestinationPath $contents
try {
    [IO.File]::WriteAllBytes($pfx, [Convert]::FromBase64String($env:WINDOWS_PFX_BASE64))
    $password = ConvertTo-SecureString $env:WINDOWS_PFX_PASSWORD -AsPlainText -Force
    $cert = Import-PfxCertificate -FilePath $pfx -CertStoreLocation Cert:\CurrentUser\My -Password $password |
        Where-Object HasPrivateKey | Select-Object -First 1
    if (!$cert) { throw 'The signing certificate needs a private key.' }
    foreach ($arch in 'amd64','arm64') {
        $exe = Join-Path $contents "Music Deck/bin/MusicDeck-$arch.exe"
        & $tool.FullName sign /sha1 $cert.Thumbprint /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 $exe
        if ($LASTEXITCODE) { throw "Signing failed for $arch" }
        & $tool.FullName verify /pa /all /tw $exe
        if ($LASTEXITCODE) { throw "Signature verification failed for $arch" }
    }
    New-Item -ItemType Directory -Path signed | Out-Null
    Compress-Archive -LiteralPath (Join-Path $contents 'Music Deck') -DestinationPath "signed/$($archive.Name)"
} finally {
    if ($cert) { Remove-Item -LiteralPath "Cert:\CurrentUser\My\$($cert.Thumbprint)" -DeleteKey }
    if (Test-Path -LiteralPath $pfx) { Remove-Item -LiteralPath $pfx }
}

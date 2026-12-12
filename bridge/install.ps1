param(
    [ValidatePattern('^[a-p]{32}$')][string]$ExtensionId,
    [string]$PythonPath,
    [switch]$Uninstall
)
$ErrorActionPreference = 'Stop'
$Name = 'com.phoneboxcommunity.musicdeck'
$Key = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$Name"
$ManifestPath = Join-Path $PSScriptRoot 'native-host.json'
$LauncherPath = Join-Path $PSScriptRoot 'launch-host.cmd'

if ($Uninstall) {
    if (Test-Path $Key) {
        $Registered = (Get-Item $Key).GetValue('')
        if ($Registered -ne $ManifestPath) { throw "This key belongs to a different extracted copy. Run its uninstaller instead." }
        Remove-Item -LiteralPath $Key
    }
    foreach ($File in @($ManifestPath, $LauncherPath)) {
        if (Test-Path -LiteralPath $File) { Remove-Item -LiteralPath $File }
    }
    Write-Output 'Native bridge registration removed. Remove the extension separately in Chrome.'
    exit
}

if (!$ExtensionId) { throw 'Copy the extension ID from chrome://extensions and rerun with -ExtensionId.' }
$Candidates = @()
if ($PythonPath) {
    $Candidates += (Resolve-Path -LiteralPath $PythonPath -ErrorAction Stop).Path
} else {
    $Candidates += @(Get-Command python.exe -CommandType Application -All -ErrorAction SilentlyContinue |
        Where-Object { $_.Source -notmatch '[\\/]WindowsApps[\\/]' } | Select-Object -ExpandProperty Source)
    if (Get-Command py.exe -CommandType Application -ErrorAction SilentlyContinue) {
        $Candidates += @(& py.exe -0p 2>$null | ForEach-Object {
            if ($_ -match '([A-Za-z]:\\.+?\.exe)\s*$') { $Matches[1] }
        })
    }
}
$Python = $null
foreach ($Candidate in ($Candidates | Select-Object -Unique)) {
    if (!(Test-Path -LiteralPath $Candidate -PathType Leaf)) { continue }
    $Probe = & $Candidate -I -c "import sys, encodings, sqlite3; print(sys.executable)" 2>$null
    if ($LASTEXITCODE -eq 0 -and $Probe -and (Test-Path -LiteralPath $Probe -PathType Leaf)) {
        $Python = $Probe
        break
    }
}
if (!$Python) { throw 'No working Python 3 with encodings and SQLite. Re-run with -PythonPath pointing to a healthy python.exe.' }
if ($Python -match '[%"\r\n]|[^\x20-\x7e]') {
    throw 'This prototype requires a Python executable path without percent signs, quotes or non-ASCII characters.'
}
if (Test-Path $Key) {
    $Registered = (Get-Item $Key).GetValue('')
    if ($Registered -and $Registered -ne $ManifestPath) { throw 'A different copy is already installed; uninstall it first.' }
}
$Cmd = "@echo off`r`n`"$Python`" -I `"%~dp0host.py`"`r`n"
[IO.File]::WriteAllText($LauncherPath, $Cmd, [Text.Encoding]::ASCII)
$Manifest = @{name=$Name; description='Local YouTube Music player bridge for PhoneBox'; path=$LauncherPath; type='stdio';
    allowed_origins=@("chrome-extension://$ExtensionId/")} | ConvertTo-Json -Depth 3
[IO.File]::WriteAllText($ManifestPath, $Manifest, (New-Object Text.UTF8Encoding($false)))
$null = New-Item -Path $Key -Force
& reg.exe add "HKCU\Software\Google\Chrome\NativeMessagingHosts\$Name" /ve /t REG_SZ /d $ManifestPath /f
if ($LASTEXITCODE -ne 0) { throw 'Could not register the Chrome native bridge.' }
Write-Output 'Bridge registered for this Windows user. Keep this extracted folder in place.'
$CommandScript = Join-Path $PSScriptRoot 'command.py'
Write-Output ''
Write-Output 'In PhoneBox Settings > Shortcuts, add a program shortcut:'
Write-Output ('  Command:   ' + $Python)
Write-Output ('  Arguments: -I "' + $CommandScript + '" {value}')
Write-Output '  Takes a number: On   Minimum: 1   Maximum: 500000000000   Step: 1'
Write-Output '  Suggested shortcut ID: musicdeckcmd'

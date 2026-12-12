$ErrorActionPreference = 'Stop'
python "$PSScriptRoot\bundle.py"
if ($LASTEXITCODE) { throw 'Music Deck bundle build failed' }

# Package the Windows installer and portable build.
#
# electron-builder needs two helper archives that it fetches from GitHub releases:
# the Electron binary and winCodeSign. GitHub is unreachable from this machine
# (the connection times out), so packaging failed intermittently with a download
# timeout inside got. The nsis, 7zip and icons helpers were already cached, which
# is why some runs succeeded and others did not.
#
# The domestic mirror hosts all of them, so both mirrors are pointed there before
# invoking electron-builder. ELECTRON_MIRROR covers the Electron binary itself.
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)

$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_BUILDER_BINARIES_MIRROR = "https://registry.npmmirror.com/-/binary/electron-builder-binaries/"

Write-Host "electron mirror:         $env:ELECTRON_MIRROR"
Write-Host "builder binaries mirror: $env:ELECTRON_BUILDER_BINARIES_MIRROR"

# The matching upstream distribution is also our independent runtime reference.
node (Join-Path $PSScriptRoot 'check-locked-install.mjs')
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
node node_modules/electron/install.js
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
node (Join-Path $PSScriptRoot 'check-locked-install.mjs') --runtime
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

npx electron-builder --config electron-builder.yml
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

node (Join-Path $PSScriptRoot 'verify-packaged.mjs') 'release/current/win-unpacked'
exit $LASTEXITCODE

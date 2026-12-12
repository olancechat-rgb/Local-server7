#Requires -Version 5.1
<#
.SYNOPSIS
  One command: build the portable tree, compile the installer, sign it if a
  certificate is configured, then print the artefact details.

.DESCRIPTION
  Certificate sources, in order:
    1. -Pfx / -Password
    2. -Thumbprint
    3. $env:LS7_SIGN_PFX (+ $env:LS7_SIGN_PASSWORD)
    4. $env:LS7_SIGN_THUMBPRINT
  Without any of them the build still succeeds - it is simply unsigned and the
  script says so.

.EXAMPLE
  .\scripts\build-installer.ps1
  .\scripts\build-installer.ps1 -Version 0.2.0 -Pfx usr\certs\olance.pfx -Password 'secret'
#>
[CmdletBinding()]
param(
  [string] $Version,
  [string] $Pfx,
  [string] $Password = '',
  [string] $Thumbprint,
  [switch] $SkipPackage,
  [switch] $NoSign
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root

# ---------------------------------------------------------------- version
if (-not $Version) {
  $Version = (Get-Content package.json -Raw | ConvertFrom-Json).version
}
$iss = Join-Path $root 'installer\LocalServer7.iss'
$issText = Get-Content $iss -Raw
$issVersion = ([regex]::Match($issText, '#define AppVersion\s+"([^"]+)"')).Groups[1].Value
if ($issVersion -ne $Version) {
  $issText = $issText -replace '#define AppVersion\s+"[^"]+"', "#define AppVersion     `"$Version`""
  Set-Content $iss -Value $issText -Encoding UTF8 -NoNewline
  Write-Host "iss AppVersion -> $Version"
}

# ---------------------------------------------------------------- iscc
$iscc = @(
  (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe'),
  'C:\Program Files (x86)\Inno Setup 6\ISCC.exe',
  'C:\Program Files\Inno Setup 6\ISCC.exe'
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw 'Inno Setup 6 not found. Install it: winget install -e --id JRSoftware.InnoSetup' }

# ---------------------------------------------------------------- build
if (-not $SkipPackage) {
  Write-Host '== portable tree' -ForegroundColor Cyan
  node scripts/package-portable.mjs
  if ($LASTEXITCODE -ne 0) { throw 'package-portable failed' }
}

Write-Host '== installer' -ForegroundColor Cyan
& $iscc $iss | Select-Object -Last 4
if ($LASTEXITCODE -ne 0) { throw 'ISCC failed' }

$setup = Join-Path $root "release\LocalServer7-Setup-$Version.exe"
if (-not (Test-Path $setup)) { throw "expected installer missing: $setup" }

# ---------------------------------------------------------------- sign
if (-not $NoSign) {
  if (-not $Pfx -and $env:LS7_SIGN_PFX) { $Pfx = $env:LS7_SIGN_PFX; if (-not $Password) { $Password = $env:LS7_SIGN_PASSWORD } }
  if (-not $Thumbprint -and $env:LS7_SIGN_THUMBPRINT) { $Thumbprint = $env:LS7_SIGN_THUMBPRINT }

  if ($Pfx -and (Test-Path $Pfx)) {
    Write-Host '== signing with PFX' -ForegroundColor Cyan
    & (Join-Path $root 'scripts\sign.ps1') -Path $setup -Pfx $Pfx -Password $Password
  } elseif ($Thumbprint) {
    Write-Host '== signing with certificate store' -ForegroundColor Cyan
    & (Join-Path $root 'scripts\sign.ps1') -Path $setup -Thumbprint $Thumbprint
  } else {
    Write-Warning 'No certificate configured - installer is UNSIGNED (SmartScreen will warn).'
    Write-Host  'Set LS7_SIGN_PFX + LS7_SIGN_PASSWORD, or pass -Pfx/-Thumbprint, then re-run with -SkipPackage.' -ForegroundColor DarkGray
  }
}

# ---------------------------------------------------------------- report
$file = Get-Item $setup
$hash = (Get-FileHash $setup -Algorithm SHA256).Hash.ToLower()
Write-Host ''
Write-Host '== result' -ForegroundColor Green
Write-Host ("  {0}" -f $file.FullName)
Write-Host ("  {0:N1} MB  ({1} bytes)" -f ($file.Length / 1MB), $file.Length)
Write-Host ("  sha256 {0}" -f $hash)
Get-AuthenticodeSignature $setup | Select-Object Status, @{n = 'Signer'; e = { $_.SignerCertificate.Subject } } | Format-List

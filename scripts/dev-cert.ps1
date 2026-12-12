#Requires -Version 5.1
<#
.SYNOPSIS
  Create a self-signed code-signing certificate so the signing pipeline can be
  tested end to end without buying a certificate.

.DESCRIPTION
  The certificate lives in Cert:\CurrentUser\My and is exported to
  usr\certs\ls7-dev.pfx (no password, git-ignored). Windows will show
  "Unknown publisher" for files signed with it - that is expected. It proves the
  build → sign → verify chain works; replace it with a real certificate before
  distributing.

.EXAMPLE
  .\scripts\dev-cert.ps1
  .\scripts\sign.ps1 -Path release\LocalServer7-Setup-0.1.0.exe -Thumbprint <printed thumbprint>
#>
[CmdletBinding()]
param(
  [string] $Subject = 'CN=Local Server 7 Dev, O=Olance AI, C=BD',
  [string] $OutDir
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
if (-not $OutDir) { $OutDir = Join-Path $root 'usr\certs' }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

Write-Host "Creating code-signing certificate: $Subject"
$cert = New-SelfSignedCertificate `
  -Type CodeSigningCert `
  -Subject $Subject `
  -KeyUsage DigitalSignature `
  -KeyAlgorithm RSA `
  -KeyLength 3072 `
  -HashAlgorithm SHA256 `
  -CertStoreLocation 'Cert:\CurrentUser\My' `
  -NotAfter (Get-Date).AddYears(2) `
  -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')

$pfx = Join-Path $OutDir 'ls7-dev.pfx'
# PowerShell 5.1 refuses an empty -String for ConvertTo-SecureString, so the dev
# export gets a generated password, written next to the file (dev folder only).
$plain = -join ((48..57) + (97..122) | Get-Random -Count 20 | ForEach-Object { [char]$_ })
$pwd = ConvertTo-SecureString -String $plain -Force -AsPlainText
Export-PfxCertificate -Cert $cert -FilePath $pfx -Password $pwd | Out-Null
Set-Content -Path "$pfx.txt" -Value $plain -Encoding ASCII

Write-Host ''
Write-Host "Thumbprint : $($cert.Thumbprint)"
Write-Host "PFX        : $pfx  (password in $pfx.txt)"
Write-Host ''
Write-Host 'Sign a build with it:' -ForegroundColor Cyan
Write-Host "  .\scripts\sign.ps1 -Path release\LocalServer7-Setup-0.1.0.exe -Thumbprint $($cert.Thumbprint)"
Write-Host "  .\scripts\sign.ps1 -Path release\LocalServer7-Setup-0.1.0.exe -Pfx $pfx -Password (Get-Content $pfx.txt)"
Write-Host ''
Write-Host 'To silence the browser/download warning on THIS machine only, trust the' -ForegroundColor DarkGray
Write-Host 'certificate manually: certmgr.msc -> Trusted Publishers -> import the .cer' -ForegroundColor DarkGray
Write-Host 'Never ship a self-signed build to customers.' -ForegroundColor Yellow

$cer = Join-Path $OutDir 'ls7-dev.cer'
Export-Certificate -Cert $cert -FilePath $cer | Out-Null
Write-Host "Public part: $cer"

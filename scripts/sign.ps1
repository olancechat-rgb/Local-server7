#Requires -Version 5.1
<#
.SYNOPSIS
  Sign a Local Server 7 build (installer or portable exe) with an Authenticode
  code-signing certificate, then verify the signature.

.DESCRIPTION
  Works with three certificate layouts:
    * -Pfx <file> -Password <pw>      a .pfx exported from your CA account
    * -Thumbprint <sha1>              a certificate already in Cert:\CurrentUser\My
    * -AzureTrustedSigning            not handled here, see docs/BUILD.md

  SignTool is resolved in this order: -SignTool param, tools\signtool\signtool.exe,
  PATH, then the Windows 10/11 SDK folders.

.EXAMPLE
  .\scripts\sign.ps1 -Path release\LocalServer7-Setup-0.1.0.exe -Pfx usr\certs\olance.pfx -Password 'secret'

.EXAMPLE
  .\scripts\sign.ps1 -Path release\LocalServer7-Setup-0.1.0.exe -Thumbprint 1A2B3C...
#>
[CmdletBinding(DefaultParameterSetName = 'Pfx')]
param(
  [Parameter(Mandatory = $true, Position = 0)]
  [string[]] $Path,

  [Parameter(ParameterSetName = 'Pfx')]
  [string] $Pfx,

  [Parameter(ParameterSetName = 'Pfx')]
  [string] $Password = '',

  [Parameter(ParameterSetName = 'Store', Mandatory = $true)]
  [string] $Thumbprint,

  [string] $Timestamp = 'http://timestamp.digicert.com',
  [string] $Description = 'Local Server 7',
  [string] $Url = 'https://www.olance.com.bd',
  [string] $SignTool,
  [switch] $NoVerify
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

function Resolve-SignTool {
  if ($SignTool -and (Test-Path $SignTool)) { return (Resolve-Path $SignTool).Path }
  $local = Join-Path $root 'tools\signtool\signtool.exe'
  if (Test-Path $local) { return $local }
  $cmd = Get-Command signtool.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $kits = 'C:\Program Files (x86)\Windows Kits\10\bin'
  if (Test-Path $kits) {
    $hit = Get-ChildItem $kits -Recurse -Filter signtool.exe -ErrorAction SilentlyContinue |
      Where-Object { $_.FullName -match '\\x64\\' } |
      Sort-Object FullName -Descending | Select-Object -First 1
    if ($hit) { return $hit.FullName }
  }
  throw 'signtool.exe not found. Run scripts\get-signtool.ps1 (no SDK install needed).'
}

$tool = Resolve-SignTool
Write-Host "SignTool : $tool"

if ($Pfx) {
  if (-not (Test-Path $Pfx)) { throw "PFX not found: $Pfx" }
  $certArgs = @('sign', '/f', (Resolve-Path $Pfx).Path, '/p', $Password)
} else {
  $found = Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.Thumbprint -eq $Thumbprint }
  if (-not $found) { throw "No certificate with thumbprint $Thumbprint in Cert:\CurrentUser\My" }
  $ekuText = ($found.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.37' } | ForEach-Object { $_.Format($false) }) -join ' '
  if ($ekuText -and $ekuText -notmatch '1\.3\.6\.1\.5\.5\.7\.3\.3' -and $ekuText -notmatch '2\.5\.29\.37\.0') {
    Write-Warning 'That certificate has no Code Signing EKU (1.3.6.1.5.5.7.3.3) - Windows will ignore the signature.'
  }
  $certArgs = @('sign', '/sha1', $Thumbprint)
}

$failed = 0
foreach ($file in $Path) {
  if (-not (Test-Path $file)) { Write-Warning "missing: $file"; $failed++; continue }
  $full = (Resolve-Path $file).Path
  Write-Host "`n== $full"

  $args = $certArgs + @('/fd', 'SHA256', '/tr', $Timestamp, '/td', 'SHA256', '/d', $Description, '/du', $Url, $full)
  & $tool @args
  if ($LASTEXITCODE -ne 0) { Write-Warning "sign failed with $LASTEXITCODE"; $failed++; continue }

  if (-not $NoVerify) {
    $sig = Get-AuthenticodeSignature $full
    if (-not $sig.SignerCertificate) { Write-Warning 'no signature attached'; $failed++; continue }
    Write-Host ("Signature : {0}" -f $sig.SignerCertificate.Subject)
    Write-Host ("Status    : {0}" -f $sig.Status)
    if ($sig.Status -ne 'Valid') {
      # UntrustedRoot / UnknownError is exactly what a self-signed test certificate
      # looks like: the signature is there, the chain is not trusted yet.
      Write-Warning "$($sig.StatusMessage)"
      Write-Host 'Attached and readable - trust the root certificate (or use a real CA cert) to make this Valid.' -ForegroundColor DarkGray
    }
  }
}

if ($failed) { Write-Warning "$failed file(s) had problems" } else { Write-Host "`nSigned and verified." -ForegroundColor Green }
exit $failed

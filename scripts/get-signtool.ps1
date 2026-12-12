#Requires -Version 5.1
<#
.SYNOPSIS
  Download SignTool without installing the Windows SDK.

.DESCRIPTION
  Pulls the Microsoft.Windows.SDK.BuildTools NuGet package, keeps only
  signtool.exe (x64) in tools\signtool\, and prints its version. About 22 MB in,
  0.5 MB out. Run once per machine.
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$dir = Join-Path $root 'tools\signtool'
$target = Join-Path $dir 'signtool.exe'

if (Test-Path $target) {
  Write-Host "SignTool already present: $target"
  & $target /? 2>&1 | Select-Object -First 1
  exit 0
}

New-Item -ItemType Directory -Force -Path $dir | Out-Null
$nupkg = Join-Path $dir 'buildtools.zip'
$extract = Join-Path $dir 'extract'

Write-Host 'Downloading Microsoft.Windows.SDK.BuildTools...'
Invoke-WebRequest -Uri 'https://www.nuget.org/api/v2/package/Microsoft.Windows.SDK.BuildTools' -OutFile $nupkg -UseBasicParsing -TimeoutSec 600

Write-Host 'Extracting signtool.exe...'
if (Test-Path $extract) { Remove-Item $extract -Recurse -Force }
Expand-Archive -Path $nupkg -DestinationPath $extract -Force
$exe = Get-ChildItem $extract -Recurse -Filter signtool.exe |
  Where-Object { $_.FullName -match '\\x64\\' } |
  Sort-Object FullName -Descending | Select-Object -First 1
if (-not $exe) { throw 'signtool.exe not found inside the package' }
Copy-Item $exe.FullName $target -Force
Remove-Item $nupkg -Force
Remove-Item $extract -Recurse -Force

Write-Host "Done: $target" -ForegroundColor Green
Write-Host 'Now run: .\scripts\dev-cert.ps1  (test)   or   .\scripts\sign.ps1 -Path <file> -Pfx <pfx>'

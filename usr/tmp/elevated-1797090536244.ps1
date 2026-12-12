$ErrorActionPreference = 'Stop'

$ErrorActionPreference = 'Stop'
$hosts = 'C:\Windows\System32\drivers\etc\hosts'
Copy-Item -LiteralPath $hosts -Destination 'D:\localserver7\data\backups\hosts-1797090536226.bak' -Force -ErrorAction SilentlyContinue
$block = Get-Content -LiteralPath 'D:\localserver7\usr\tmp\hosts-block-1797090536226.txt' -Raw
Add-Content -LiteralPath $hosts -Value $block -Encoding ASCII
Write-Output 'OK'


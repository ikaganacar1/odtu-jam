param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$wifi = Get-NetAdapter -Physical | Where-Object {
    $_.Status -eq 'Up' -and ($_.NdisPhysicalMedium -eq 'Native 802.11' -or $_.Name -match 'Wi-?Fi|WLAN')
}
$address = $wifi | ForEach-Object {
    Get-NetIPAddress -InterfaceIndex $_.ifIndex -AddressFamily IPv4
} | Where-Object {
    $_.AddressState -eq 'Preferred' -and $_.IPAddress -notlike '169.254.*'
} | Select-Object -First 1 -ExpandProperty IPAddress
if (-not $address) { throw 'Etkin Wi-Fi adresi bulunamadi.' }
$port = 3012
if (Test-Path -LiteralPath '.env') {
    $setting = Get-Content -LiteralPath '.env' | Where-Object { $_ -match '^MUSHRUSH_PORT=\d+$' } | Select-Object -First 1
    if ($setting) { $port = [int]($setting.Split('=', 2)[1]) }
}
if ($env:MUSHRUSH_PORT) { $port = [int]$env:MUSHRUSH_PORT }
$url = "http://${address}:${port}/"
if (-not $CheckOnly) {
    $env:MUSHRUSH_BIND = '0.0.0.0'
    docker compose up -d --wait
    if ($LASTEXITCODE -ne 0) { throw 'Docker baslatilamadi. Docker Desktop acikken tekrar dene.' }
    Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 5 | Out-Null
    Start-Process $url
}
Write-Output $url

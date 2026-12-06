param(
    [string]$HealthUrl = ""
)

$ErrorActionPreference = "Stop"
$port = 5678
if ($env:N8N_PORT) {
    if ($env:N8N_PORT -notmatch '^\d+$' -or [int]$env:N8N_PORT -lt 1 -or [int]$env:N8N_PORT -gt 65535) { throw "N8N_PORT must be an integer from 1 to 65535." }
    $port = [int]$env:N8N_PORT
}
if (-not $HealthUrl) { $HealthUrl = "http://127.0.0.1:$port/healthz" }
$healthUri = [Uri]$HealthUrl
if ($healthUri.Scheme -ne "http" -or $healthUri.DnsSafeHost -notin @("127.0.0.1", "::1") -or $healthUri.Port -ne $port) {
    throw "HealthUrl must use http://127.0.0.1 (or ::1) on the configured N8N_PORT."
}
$n8n = Get-Command n8n -ErrorAction SilentlyContinue
if (-not $n8n) {
    throw "n8n was not found on PATH. Install or activate your existing local n8n installation, then rerun this script."
}

$listenerState = & (Join-Path $PSScriptRoot "assert-loopback-listener.ps1") -Port $port
if ($listenerState -ne "none") {
    try {
        $response = Invoke-WebRequest -Uri $HealthUrl -TimeoutSec 2 -UseBasicParsing
        if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 300) {
            Write-Output "A loopback-only service responds at $HealthUrl; leaving it untouched."
            exit 0
        }
    } catch {
        throw "Port $port has a loopback listener, but its health endpoint did not respond successfully; refusing to start another instance."
    }
    throw "Port $port is occupied by a loopback listener that did not pass the health check; refusing to start another instance."
}

$oldListenAddress = $env:N8N_LISTEN_ADDRESS
$oldHost = $env:N8N_HOST
$oldConcurrencyLimit = $env:N8N_CONCURRENCY_PRODUCTION_LIMIT
try {
    $env:N8N_LISTEN_ADDRESS = "127.0.0.1"
    $env:N8N_HOST = "127.0.0.1"
    $env:N8N_CONCURRENCY_PRODUCTION_LIMIT = "1"
    Write-Output "Starting the dedicated CRM n8n instance with loopback binding and production concurrency limit 1. Press Ctrl+C to stop it cleanly."
    & $n8n.Source start
    exit $LASTEXITCODE
} finally {
    $env:N8N_LISTEN_ADDRESS = $oldListenAddress
    $env:N8N_HOST = $oldHost
    $env:N8N_CONCURRENCY_PRODUCTION_LIMIT = $oldConcurrencyLimit
}

param(
    [Parameter(Mandatory = $true)][ValidateRange(1,65535)][int]$Port,
    [string[]]$AddressFixture
)
$ErrorActionPreference = "Stop"
if ($PSBoundParameters.ContainsKey("AddressFixture")) {
    $addresses = @($AddressFixture)
} else {
    if (-not (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue)) {
        throw "Cannot inspect TCP listeners; refusing to assume n8n is loopback-only."
    }
    try {
        $listeners = @(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction Stop)
    } catch {
        if ($_.Exception.Message -match "No matching MSFT_NetTCPConnection objects found") { Write-Output "none"; exit 0 }
        throw "Could not inspect TCP listeners on port $Port; refusing to assume n8n is loopback-only. $($_.Exception.Message)"
    }
    $addresses = @($listeners | Select-Object -ExpandProperty LocalAddress -Unique)
}
$addresses = @($addresses | Where-Object { $_ })
if ($addresses.Count -eq 0) { Write-Output "none"; exit 0 }
$unsafe = @($addresses | Where-Object { $_ -notin @("127.0.0.1", "::1", "::ffff:127.0.0.1") })
if ($unsafe.Count -gt 0) {
    $unsafeAddresses = $unsafe -join ", "
    throw "Port $Port has a non-loopback TCP listener ($unsafeAddresses); refusing to continue."
}
$addresses

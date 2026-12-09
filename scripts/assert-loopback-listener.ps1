param(
    [Parameter(Mandatory = $true)][ValidateRange(1,65535)][int]$Port,
    [string[]]$AddressFixture
)
$ErrorActionPreference = "Stop"
Import-Module (Join-Path $PSScriptRoot "windows-listener.psm1") -ErrorAction Stop
if ($PSBoundParameters.ContainsKey("AddressFixture")) {
    $addresses = @($AddressFixture)
} else {
    $addresses = @(Get-NetstatTcpListenerAddresses -Port $Port)
}
$addresses = @($addresses | Where-Object { $_ })
if ($addresses.Count -eq 0) { Write-Output "none"; exit 0 }
$unsafe = @($addresses | Where-Object { $_ -notin @("127.0.0.1", "::1", "::ffff:127.0.0.1") })
if ($unsafe.Count -gt 0) {
    $unsafeAddresses = $unsafe -join ", "
    throw "Port $Port has a non-loopback TCP listener ($unsafeAddresses); refusing to continue."
}
$addresses

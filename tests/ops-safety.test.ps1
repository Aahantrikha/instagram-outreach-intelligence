$ErrorActionPreference = "Stop"
$project = Split-Path -Parent $PSScriptRoot
$backupScript = Join-Path $project "scripts/backup-n8n.ps1"
$listenerScript = Join-Path $project "scripts/assert-loopback-listener.ps1"
$temp = Join-Path ([IO.Path]::GetTempPath()) ("outreach-ops-test-" + [Guid]::NewGuid().ToString("N"))
$source = Join-Path $temp "n8n-data"
$protected = Join-Path $temp "protected"
New-Item -ItemType Directory -Path $source,$protected -Force | Out-Null
Set-Content -LiteralPath (Join-Path $source "config") -Value "fixture-encryption-key"
Set-Content -LiteralPath (Join-Path $source ".hidden") -Value "fixture"
$assertions = 0

try {
    try {
        & $backupScript -SourceFolder $source -BackupFolder $protected -IStoppedN8n
        throw "Expected protected-destination attestation requirement."
    } catch {
        if ($_.Exception.Message -notmatch "IConfirmBackupDestinationProtected") { throw }
    }
    $assertions++

    try {
        & $backupScript -SourceFolder $source -BackupFolder $source -IStoppedN8n -IConfirmBackupDestinationProtected
        throw "Expected canonical source-equals-destination rejection."
    } catch {
        if ($_.Exception.Message -notmatch "must be different folders") { throw }
    }
    $assertions++

    $nested = Join-Path $source "nested"
    New-Item -ItemType Directory -Path $nested | Out-Null
    try {
        & $backupScript -SourceFolder $source -BackupFolder $nested -IStoppedN8n -IConfirmBackupDestinationProtected
        throw "Expected destination-inside-source rejection."
    } catch {
        if ($_.Exception.Message -notmatch "must not contain one another") { throw }
    }
    $assertions++

    try {
        & $backupScript -SourceFolder $protected -BackupFolder $temp -IStoppedN8n -IConfirmBackupDestinationProtected
        throw "Expected source-inside-destination rejection."
    } catch {
        if ($_.Exception.Message -notmatch "must not contain one another") { throw }
    }
    $assertions++

    & $backupScript -SourceFolder $source -BackupFolder $protected -IStoppedN8n -IConfirmBackupDestinationProtected | Out-Null
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = Get-ChildItem -LiteralPath $protected -Filter "*.zip" | Select-Object -First 1
    $zip = [IO.Compression.ZipFile]::OpenRead($archive.FullName)
    try { $entries = @($zip.Entries | ForEach-Object FullName) } finally { $zip.Dispose() }
    if (-not ($entries | Where-Object { $_ -match '(^|/)config$' }) -or -not ($entries | Where-Object { $_ -match '(^|/)\.hidden$' })) { throw "Backup archive omitted config or hidden fixture files." }
    $assertions++

    $restored = Join-Path $temp "restored-data"
    [IO.Compression.ZipFile]::ExtractToDirectory($archive.FullName, $restored)
    if ((Get-Content -LiteralPath (Join-Path $restored "config") -Raw).Trim() -ne "fixture-encryption-key" -or
        (Get-Content -LiteralPath (Join-Path $restored ".hidden") -Raw).Trim() -ne "fixture") {
        throw "Restored archive did not preserve the config key and hidden file fixtures."
    }
    $assertions++

    $address = & $listenerScript -Port 48991 -AddressFixture @("127.0.0.1", "::1")
    if ($address -notcontains "127.0.0.1" -or $address -notcontains "::1") { throw "Loopback fixture was not accepted: $address" }
    $assertions++
    try {
        & $listenerScript -Port 48992 -AddressFixture @("0.0.0.0") | Out-Null
        throw "Expected wildcard listener fixture rejection."
    } catch {
        if ($_.Exception.Message -notmatch "non-loopback TCP listener") { throw }
    }
    $assertions++

    $startText = Get-Content -LiteralPath (Join-Path $project "scripts/start-n8n.ps1") -Raw
    if ($startText -notmatch 'N8N_LISTEN_ADDRESS = "127\.0\.0\.1"' -or $startText -notmatch 'N8N_CONCURRENCY_PRODUCTION_LIMIT = "1"' -or $startText -notmatch 'assert-loopback-listener\.ps1') { throw "Startup script does not force loopback binding, inspect loopback listeners, and serialize production executions." }
    $assertions++
    Write-Output "PASS $assertions Windows operations safety assertions."
} finally {
    Remove-Item -LiteralPath $temp -Recurse -Force
}

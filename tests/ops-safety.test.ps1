$ErrorActionPreference = "Stop"
$project = Split-Path -Parent $PSScriptRoot
$backupScript = Join-Path $project "scripts/backup-n8n.ps1"
$listenerScript = Join-Path $project "scripts/assert-loopback-listener.ps1"
$listenerModule = Join-Path $project "scripts/windows-listener.psm1"
$temp = Join-Path ([IO.Path]::GetTempPath()) ("outreach-ops-test-" + [Guid]::NewGuid().ToString("N"))
$source = Join-Path $temp "n8n-data"
$protected = Join-Path $temp "protected"
New-Item -ItemType Directory -Path $source,$protected -Force | Out-Null
Set-Content -LiteralPath (Join-Path $source "config") -Value "fixture-encryption-key"
Set-Content -LiteralPath (Join-Path $source ".hidden") -Value "fixture"
$assertions = 0

try {
    Import-Module $listenerModule -Force -ErrorAction Stop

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

    $netstatFixture = @"
Active Connections

  Proto  Local Address          Foreign Address        State           PID
  TCP    127.0.0.1:48991        0.0.0.0:0              LISTENING       100
  TCP    [::1]:48991            [::]:0                 LISTENING       101
  TCP    0.0.0.0:48991          0.0.0.0:0              LISTENING       102
  TCP    [::]:48991             [::]:0                 LISTENING       103
  TCP    127.0.0.1:4899         0.0.0.0:0              LISTENING       104
"@
    foreach ($invalidOutput in @("", "netstat failed without diagnostics")) {
        try {
            ConvertFrom-NetstatTcpOutput -Output $invalidOutput -Port 48991 | Out-Null
            throw "Expected empty or unrecognized netstat output to fail closed."
        } catch {
            if ($_.Exception.Message -notmatch "empty or unrecognized") { throw }
        }
    }
    $assertions++

    $headerOnlyNetstat = @"
Active Connections

  Proto  Local Address          Foreign Address        State           PID
"@
    $headerOnlyListeners = @(ConvertFrom-NetstatTcpOutput -Output $headerOnlyNetstat -Port 48991)
    if ($headerOnlyListeners.Count -ne 0) { throw "Recognized header-only netstat output should report no listeners." }
    $assertions++

    $parsedListeners = @(ConvertFrom-NetstatTcpOutput -Output $netstatFixture -Port 48991)
    if ($parsedListeners.Count -ne 4 -or
        $parsedListeners -notcontains "127.0.0.1" -or
        $parsedListeners -notcontains "::1" -or
        $parsedListeners -notcontains "0.0.0.0" -or
        $parsedListeners -notcontains "::") {
        throw "Netstat IPv4/IPv6 listener parsing was incorrect: $($parsedListeners -join ', ')"
    }
    $assertions++

    $loopbackNetstat = @"
  Proto  Local Address          Foreign Address        State           PID
  TCP    127.0.0.1:48991        0.0.0.0:0              LISTENING       100
  TCP    [::1]:48991            [::]:0                 LISTENING       101
"@
    $parsedLoopbacks = @(ConvertFrom-NetstatTcpOutput -Output $loopbackNetstat -Port 48991)
    $acceptedLoopbacks = & $listenerScript -Port 48991 -AddressFixture $parsedLoopbacks
    if ($acceptedLoopbacks -notcontains "127.0.0.1" -or $acceptedLoopbacks -notcontains "::1") { throw "Parsed IPv4/IPv6 loopback listeners were not accepted." }
    $assertions++

    try {
        $parsedNonLoopbacks = @($parsedListeners | Where-Object { $_ -in @("0.0.0.0", "::") })
        & $listenerScript -Port 48992 -AddressFixture $parsedNonLoopbacks | Out-Null
        throw "Expected wildcard listener fixture rejection."
    } catch {
        if ($_.Exception.Message -notmatch "non-loopback TCP listener") { throw }
    }
    $assertions++

    $missingNetstat = Join-Path $temp "missing-netstat.exe"
    try {
        Get-NetstatTcpListenerAddresses -Port 48993 -NetstatPath $missingNetstat -TimeoutMilliseconds 250 | Out-Null
        throw "Expected a missing listener-inspection executable to fail closed."
    } catch {
        if ($_.Exception.Message -notmatch "Could not inspect TCP listeners; refusing to assume n8n is loopback-only") { throw }
    }
    $assertions++

    $powerShellExecutable = Join-Path $PSHOME "pwsh.exe"
    if (-not (Test-Path -LiteralPath $powerShellExecutable -PathType Leaf)) { throw "Could not find PowerShell executable for the timeout fixture." }
    $timeoutError = $null
    $watch = [Diagnostics.Stopwatch]::StartNew()
    try {
        Invoke-BoundedProcessOutput -FilePath $powerShellExecutable -ArgumentString '-NoProfile -Command "Start-Sleep -Seconds 30"' -TimeoutMilliseconds 250 | Out-Null
        throw "Expected listener inspection timeout."
    } catch {
        $timeoutError = $_.Exception.Message
    } finally {
        $watch.Stop()
    }
    if ($timeoutError -notmatch "timed out after 250 ms; terminated process (?<ProcessId>\d+)" -or $watch.ElapsedMilliseconds -gt 7000) {
        throw "Listener inspection timeout was not bounded and fail-closed: $timeoutError ($($watch.ElapsedMilliseconds) ms)."
    }
    $timedOutProcessId = [int]$Matches.ProcessId
    if (Get-Process -Id $timedOutProcessId -ErrorAction SilentlyContinue) {
        throw "Timed out listener-inspection child process $timedOutProcessId was still running after Kill."
    }
    $assertions++

    $startText = Get-Content -LiteralPath (Join-Path $project "scripts/start-n8n.ps1") -Raw
    if ($startText -notmatch 'N8N_LISTEN_ADDRESS = "127\.0\.0\.1"' -or $startText -notmatch 'N8N_CONCURRENCY_PRODUCTION_LIMIT = "1"' -or $startText -notmatch 'assert-loopback-listener\.ps1') { throw "Startup script does not force loopback binding, inspect loopback listeners, and serialize production executions." }
    $assertions++
    Write-Output "PASS $assertions Windows operations safety assertions."
} finally {
    Remove-Item -LiteralPath $temp -Recurse -Force
}

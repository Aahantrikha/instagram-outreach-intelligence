Set-StrictMode -Version Latest

function Invoke-BoundedProcessOutput {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [string]$ArgumentString = "",
        [ValidateRange(50, 30000)][int]$TimeoutMilliseconds = 3000
    )

    $startInfo = New-Object System.Diagnostics.ProcessStartInfo
    $startInfo.FileName = $FilePath
    $startInfo.Arguments = $ArgumentString
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true

    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $startInfo
    try {
        try {
            if (-not $process.Start()) {
                throw "The listener inspection process did not start."
            }
        } catch {
            throw "Could not start listener inspection executable '$FilePath': $($_.Exception.Message)"
        }

        # Drain both streams asynchronously so a full pipe cannot block the process
        # before the bounded wait completes.
        $stdoutTask = $process.StandardOutput.ReadToEndAsync()
        $stderrTask = $process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit($TimeoutMilliseconds)) {
            $processId = $process.Id
            try { $process.Kill() } catch { }
            if (-not $process.WaitForExit(5000)) {
                throw "Listener inspection timed out after $TimeoutMilliseconds ms and process $processId did not terminate after Kill."
            }
            throw "Listener inspection timed out after $TimeoutMilliseconds ms; terminated process $processId."
        }
        $process.WaitForExit()

        [pscustomobject]@{
            ExitCode = $process.ExitCode
            StandardOutput = $stdoutTask.GetAwaiter().GetResult()
            StandardError = $stderrTask.GetAwaiter().GetResult()
        }
    } finally {
        $process.Dispose()
    }
}

function ConvertFrom-NetstatTcpOutput {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true)][AllowEmptyString()][string]$Output,
        [Parameter(Mandatory = $true)][ValidateRange(1,65535)][int]$Port
    )

    $addresses = [System.Collections.Generic.List[string]]::new()
    $sawTcpRow = $false
    $sawActiveConnections = $false
    $sawColumnHeader = $false
    $knownStates = @(
        "LISTENING", "ESTABLISHED", "SYN_SENT", "SYN_RECEIVED", "FIN_WAIT_1",
        "FIN_WAIT_2", "CLOSE_WAIT", "CLOSING", "LAST_ACK", "TIME_WAIT", "DELETE_TCB", "CLOSED"
    )

    foreach ($line in ($Output -split "`r?`n")) {
        if ($line -match '^\s*Active Connections\s*$') { $sawActiveConnections = $true; continue }
        if ($line -match '^\s*Proto\s+Local Address\s+Foreign Address\s+State\s+PID\s*$') { $sawColumnHeader = $true; continue }
        if ($line -notmatch '^\s*TCP(?:\s|$)') { continue }
        $sawTcpRow = $true

        if ($line -notmatch '^\s*TCP\s+(?<Local>\S+)\s+\S+\s+(?<State>\S+)\s+\d+\s*$') {
            throw "Could not parse a TCP row from netstat output; refusing to assume the port is unused."
        }
        $state = $Matches.State.ToUpperInvariant()
        if ($state -notin $knownStates) {
            throw "Unknown TCP state '$($Matches.State)' in netstat output; refusing to assume the port is unused."
        }

        $localEndpoint = $Matches.Local
        if ($localEndpoint -match '^\[(?<Address>.+)\]:(?<LocalPort>\d+)$') {
            $addressText = $Matches.Address
            $localPort = [int]$Matches.LocalPort
        } elseif ($localEndpoint -match '^(?<Address>[^:]+):(?<LocalPort>\d+)$') {
            $addressText = $Matches.Address
            $localPort = [int]$Matches.LocalPort
        } else {
            throw "Could not parse local TCP endpoint '$localEndpoint'; refusing to assume the port is unused."
        }

        $parsedAddress = $null
        if (-not [System.Net.IPAddress]::TryParse($addressText, [ref]$parsedAddress)) {
            throw "Could not parse local IP address '$addressText'; refusing to assume the port is unused."
        }
        if ($localPort -eq $Port -and $state -eq "LISTENING") {
            $addresses.Add($parsedAddress.ToString())
        }
    }

    if (-not $sawTcpRow -and -not ($sawActiveConnections -and $sawColumnHeader)) {
        throw "Netstat output was empty or unrecognized; refusing to assume the port is unused."
    }

    $addresses | Sort-Object -Unique
}

function Get-NetstatTcpListenerAddresses {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true)][ValidateRange(1,65535)][int]$Port,
        [string]$NetstatPath = (Join-Path $env:SystemRoot "System32\netstat.exe"),
        [ValidateRange(50,30000)][int]$TimeoutMilliseconds = 3000
    )

    try {
        $result = Invoke-BoundedProcessOutput -FilePath $NetstatPath -ArgumentString "-ano -p tcp" -TimeoutMilliseconds $TimeoutMilliseconds
    } catch {
        throw "Could not inspect TCP listeners; refusing to assume n8n is loopback-only. $($_.Exception.Message)"
    }
    if ($result.ExitCode -ne 0) {
        $detail = $result.StandardError.Trim()
        if (-not $detail) { $detail = "netstat exited with code $($result.ExitCode)." }
        throw "Could not inspect TCP listeners; refusing to assume n8n is loopback-only. $detail"
    }

    ConvertFrom-NetstatTcpOutput -Output $result.StandardOutput -Port $Port
}

Export-ModuleMember -Function Invoke-BoundedProcessOutput, ConvertFrom-NetstatTcpOutput, Get-NetstatTcpListenerAddresses

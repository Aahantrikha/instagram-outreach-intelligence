param(
    [Parameter(Mandatory = $true)][string]$SourceFolder,
    [Parameter(Mandatory = $true)][string]$BackupFolder,
    [switch]$IStoppedN8n,
    [switch]$IConfirmBackupDestinationProtected
)

$ErrorActionPreference = "Stop"
if (-not $IStoppedN8n) { throw "Stop n8n cleanly first, then pass -IStoppedN8n to confirm the data directory is idle." }
if (-not $IConfirmBackupDestinationProtected) { throw "Confirm the existing backup destination is encrypted/protected, then pass -IConfirmBackupDestinationProtected. The ZIP created by this script is not encrypted." }
$source = (Resolve-Path -LiteralPath $SourceFolder).Path.TrimEnd('\')
$destinationInput = [System.IO.Path]::GetFullPath($BackupFolder)
if (-not (Test-Path -LiteralPath $destinationInput -PathType Container)) { throw "Backup destination must already exist and should be encrypted/protected: $destinationInput" }
$destination = (Resolve-Path -LiteralPath $destinationInput).Path.TrimEnd('\')
if ([string]::Equals($source, $destination, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Source and backup destination must be different folders."
}
if ($destination.StartsWith($source + '\', [System.StringComparison]::OrdinalIgnoreCase) -or $source.StartsWith($destination + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Source and backup destination must not contain one another."
}
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$archive = Join-Path $destination "n8n-backup-$stamp.zip"
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($source, $archive, [System.IO.Compression.CompressionLevel]::Optimal, $false)
Write-Output "Created unencrypted archive $archive. It contains n8n credentials and its encryption key; keep it only in the attested protected destination."

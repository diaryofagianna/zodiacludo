[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string]$ArtifactPath,
    [string]$KeyPath = (Join-Path $HOME "d1-backup.key"),
    [string]$ExpectedSha256
)
$ErrorActionPreference = "Stop"
function Write-Result([hashtable]$Data) { $Data | ConvertTo-Json -Depth 4 }
try {
    $repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
    $repoPrefix = $repoRoot + [System.IO.Path]::DirectorySeparatorChar
    $keyFullPath = [System.IO.Path]::GetFullPath($KeyPath)
    $artifactFullPath = [System.IO.Path]::GetFullPath($ArtifactPath)
    if ($keyFullPath.StartsWith($repoPrefix, [System.StringComparison]::OrdinalIgnoreCase)) { throw "Private key must stay outside the repository." }
    if (-not (Test-Path -LiteralPath $keyFullPath -PathType Leaf)) { throw "Private key file was not found." }
    if (-not (Test-Path -LiteralPath $artifactFullPath -PathType Leaf)) { throw "Encrypted backup artifact was not found." }
    $artifactHash = Get-FileHash -LiteralPath $artifactFullPath -Algorithm SHA256
    $artifactInfo = Get-Item -LiteralPath $artifactFullPath
    if ($ExpectedSha256 -and ($artifactHash.Hash -ne $ExpectedSha256.ToUpperInvariant())) { throw "Artifact SHA-256 mismatch." }
    $acl = Get-Acl -LiteralPath $keyFullPath
    $restrictedSids = @("S-1-1-0", "S-1-5-11", "S-1-5-32-545")
    foreach ($entry in $acl.Access) {
        if ($entry.AccessControlType.ToString() -ne "Allow") { continue }
        try { $sid = $entry.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value } catch { continue }
        if (($restrictedSids -contains $sid) -and ($entry.FileSystemRights.ToString() -match "(Read|Write|Modify|FullControl)")) {
            throw "Key ACL grants access to a broad local group. Restrict permissions before testing."
        }
    }
    $ageCommand = Get-Command "age" -ErrorAction Stop
    $ageExecutable = if ($ageCommand.Source) { $ageCommand.Source } else { $ageCommand.Definition }
    $ageVersion = (& $ageExecutable --version 2>$null | Out-String).Trim()
    if ($LASTEXITCODE -ne 0) { throw "Could not read age version." }
    # Decrypt to the null sink. No plaintext file is created or printed.
    & $ageExecutable -d -i $keyFullPath $artifactFullPath > $null 2>$null
    $decryptExitCode = $LASTEXITCODE
    if ($decryptExitCode -ne 0) {
        Write-Result @{ result="FAIL"; reason="age decryption failed"; decryptExitCode=$decryptExitCode; ageVersion=$ageVersion; artifactBytes=$artifactInfo.Length; artifactSha256=$artifactHash.Hash; plaintextWrittenToDisk=$false }
        exit 1
    }
    Write-Result @{ result="PASS"; ageVersion=$ageVersion; artifactBytes=$artifactInfo.Length; artifactSha256=$artifactHash.Hash; keyStoredOutsideRepository=$true; broadReadGrantFound=$false; plaintextWrittenToDisk=$false; decryptExitCode=0 }
    exit 0
} catch {
    Write-Result @{ result="BLOCKED"; reason=$_.Exception.Message; plaintextWrittenToDisk=$false }
    exit 2
}

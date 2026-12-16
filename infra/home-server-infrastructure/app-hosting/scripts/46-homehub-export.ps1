<#
.SYNOPSIS
Export van HomeHub Core op de HUIDIGE Windows-server voor de migratie naar Debian. ALLEEN LEZEN voor bestaande gegevens: gebruikt het bestaande back-upscript
(Backup-HomeHubCore.ps1, VACUUM INTO: veilig terwijl Core draait) en kopieert het resultaat plus de configuratie naar een NIEUWE map. Wijzigt/verwijdert niets.
.PARAMETER Out   Nieuwe exportmap (mag niet bestaan).
.PARAMETER HomeHubPath  Map met de HomeHub-scripts (standaard D:\HomeHub-tools: ops\windows\changing\Backup-HomeHubCore.ps1).
.PARAMETER DataDir      D:\HomeHubData
.NOTES  Niet op Windows uitgevoerd door de ontwikkelomgeving (alleen parser-controle). Gebruik eerst -WhatIf.
#>
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][string]$Out,
    [string]$HomeHubPath = 'D:\HomeHub-tools',
    [string]$DataDir = 'D:\HomeHubData'
)
$ErrorActionPreference = 'Stop'
if (Test-Path -LiteralPath $Out) { throw "Exportmap bestaat al: $Out (nooit overschrijven)." }
$backupScript = Join-Path $HomeHubPath 'ops\windows\changing\Backup-HomeHubCore.ps1'
if (-not (Test-Path -LiteralPath $backupScript)) { throw "Back-upscript niet gevonden: $backupScript" }
$backupDir = Join-Path $DataDir 'backups'
if ($PSCmdlet.ShouldProcess($Out, 'Back-up maken en exportbundel schrijven')) {
    & $backupScript -DataDir $DataDir -Keep 14
    $newest = Get-ChildItem -LiteralPath $backupDir -Filter 'homehub-*.db' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $newest) { throw 'Geen back-up gevonden na het back-upscript.' }
    New-Item -ItemType Directory -Path $Out | Out-Null
    Copy-Item -LiteralPath $newest.FullName -Destination (Join-Path $Out 'homehub.db')
    $env = Join-Path $DataDir 'core.env'
    if (Test-Path -LiteralPath $env) { Copy-Item -LiteralPath $env -Destination (Join-Path $Out 'core.env.windows') }   # ter vergelijking; wordt NIET blind overgenomen
    # Bewust NIET gekopieerd: ha.token (nieuw token op de nieuwe host), update-agentmap en sleutels (Windows-specifiek).
    $lines = foreach ($f in 'homehub.db','core.env.windows') { $p = Join-Path $Out $f; if (Test-Path -LiteralPath $p) { '{0}  {1}' -f (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLower(), $f } }
    Set-Content -LiteralPath (Join-Path $Out 'SHA256SUMS') -Value $lines -Encoding ascii
    Set-Content -LiteralPath (Join-Path $Out 'manifest.json') -Value ('{{"app":"homehub","exportedAt":"{0}"}}' -f (Get-Date).ToUniversalTime().ToString('o')) -Encoding ascii
    Write-Host "Export klaar in $Out. Vertrouwelijk (gebruikers, sessies, instellingen, auditlog): kopieer versleuteld en bewaar buiten de server."
}

<#
.SYNOPSIS
  02 — Controleert of de back-ups bruikbaar zijn VOORDAT Proxmox wordt geïnstalleerd. Alleen lezen. Exitcode 0 = GO, 2 = NO-GO.
.DESCRIPTION
  Geen aannames over paden: alle locaties zijn verplichte parameters. Bij elke twijfel (back-up ontbreekt, op dezelfde fysieke schijf,
  te oud, steekproef verschilt, onduidelijke doelschijf) is de uitkomst NO-GO voor de installatie.
  Voorbeeld:
    .\02-windows-backup-check.ps1 -VmMap 'D:\VMs' -BackupMap 'E:\Backup\VMs' -HomeAssistantBackup 'E:\Backup\HA\core.tar' -ProxmoxDoelschijfModel 'Samsung SSD 870'
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$VmMap,
  [Parameter(Mandatory)][string]$BackupMap,
  [Parameter(Mandatory)][string]$HomeAssistantBackup,
  [Parameter(Mandatory)][string]$ProxmoxDoelschijfModel,      # de SSD waarop Proxmox komt: expliciet benoemd (geen aanname)
  [string[]]$ExtraBackups = @(),                               # bijv. HomeHub-export, databases, configuraties
  [ValidateRange(1,168)][int]$MaxUurOud = 48,
  [ValidateRange(1,50)][int]$Steekproef = 5,
  [string]$Uitvoer = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) ("hsi-backupcheck-{0:yyyyMMdd-HHmm}.txt" -f (Get-Date)))
)
$ErrorActionPreference = 'Stop'
$regels = New-Object System.Collections.Generic.List[string]; $nogo = New-Object System.Collections.Generic.List[string]
function R([string]$t) { $regels.Add($t); Write-Host $t }
function NOGO([string]$t) { $nogo.Add($t); R "NO-GO: $t" }
function OK([string]$t) { R "OK    $t" }
function Hash([string]$p) { (Get-FileHash -Algorithm SHA256 -Path $p).Hash }
function DiskVan([string]$pad) { try { $l = (Get-Item $pad).PSDrive.Name; (Get-Partition -DriveLetter $l -ErrorAction Stop | Get-Disk).Number } catch { $null } }

R ("Back-upcontrole {0:yyyy-MM-dd HH:mm} - alleen lezen" -f (Get-Date))
foreach ($p in @($VmMap, $BackupMap, $HomeAssistantBackup) + $ExtraBackups) { if (-not (Test-Path $p)) { NOGO "Pad bestaat niet: $p" } }
if ($nogo.Count) { $regels | Set-Content $Uitvoer -Encoding UTF8; exit 2 }

# 1. Fysieke scheiding: back-up op een ANDERE fysieke schijf dan de bron
$dSrc = DiskVan $VmMap; $dBak = DiskVan $BackupMap
if ($null -eq $dSrc -or $null -eq $dBak) { NOGO 'Kon niet vaststellen op welke fysieke schijf bron en back-up staan' }
elseif ($dSrc -eq $dBak) { NOGO "Bron en back-up staan op DEZELFDE fysieke schijf (disk $dSrc): beschermt niet tegen een schijfdefect" }
else { OK "Bron (disk $dSrc) en back-up (disk $dBak) staan op verschillende fysieke schijven" }

# 2. Doelschijf voor Proxmox: eenduidig en NIET de systeemschijf
$doel = @(Get-PhysicalDisk | Where-Object { $_.FriendlyName -like "*$ProxmoxDoelschijfModel*" })
if ($doel.Count -ne 1) { NOGO ("Doelschijf onduidelijk: {0} schijven met '{1}' in de naam (moet precies 1 zijn)" -f $doel.Count, $ProxmoxDoelschijfModel) }
else {
  $disk = Get-Disk | Where-Object { $_.SerialNumber -eq $doel[0].SerialNumber -or $_.UniqueId -eq $doel[0].UniqueId } | Select-Object -First 1
  if ($disk -and $disk.IsBoot) { NOGO 'De gekozen doelschijf is de Windows-systeemschijf: NIET gebruiken (tenzij de Windows-schijf bewust wordt opgegeven)' }
  else { OK ("Doelschijf: {0} ({1} GB), geen bootschijf" -f $doel[0].FriendlyName, [math]::Round($doel[0].Size / 1GB)) }
  $conflict = @($dSrc, $dBak) | Where-Object { $disk -and $_ -eq $disk.Number }
  if ($conflict) { NOGO 'De doelschijf bevat de bron of de back-up: installatie zou die wissen' }
}

# 3. VM-back-ups: elke bron-VM heeft een kopie met vergelijkbare grootte
$bronVms = @(Get-ChildItem -Path $VmMap -Filter *.vmx -Recurse -Depth 4 -ErrorAction SilentlyContinue)
if ($bronVms.Count -eq 0) { NOGO "Geen .vmx-bestanden in de bronmap $VmMap" }
foreach ($v in $bronVms) {
  $naam = Split-Path (Split-Path $v.FullName) -Leaf; $src = Split-Path $v.FullName
  $kopie = Get-ChildItem -Path $BackupMap -Directory -Recurse -Depth 3 -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq $naam } | Select-Object -First 1
  if (-not $kopie) { NOGO "Geen back-up van VM-map '$naam' in $BackupMap"; continue }
  $s = (Get-ChildItem $src -Recurse -File | Measure-Object Length -Sum).Sum; $b = (Get-ChildItem $kopie.FullName -Recurse -File | Measure-Object Length -Sum).Sum
  $afw = [math]::Abs($s - $b) / [math]::Max(1, $s)
  if ($afw -gt 0.05) { NOGO ("Back-up van '{0}' wijkt {1:P0} af in grootte (bron {2} GB, kopie {3} GB)" -f $naam, $afw, [math]::Round($s / 1GB, 1), [math]::Round($b / 1GB, 1)) } else { OK ("'{0}': kopie aanwezig, grootte komt overeen" -f $naam) }
  $age = (New-TimeSpan -Start (Get-ChildItem $kopie.FullName -Recurse -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1).LastWriteTime -End (Get-Date)).TotalHours
  if ($age -gt $MaxUurOud) { NOGO ("Back-up van '{0}' is {1:N0} uur oud (max {2})" -f $naam, $age, $MaxUurOud) }
  # Steekproef: SHA-256 van enkele kleinere bestanden bron vs kopie (grote .vmdk's: alleen aanwezigheid + grootte)
  $kl = Get-ChildItem $src -Recurse -File | Where-Object { $_.Length -lt 200MB } | Get-Random -Count ([math]::Min($Steekproef, 50)) -ErrorAction SilentlyContinue
  foreach ($f in $kl) { $rel = $f.FullName.Substring($src.Length).TrimStart('\'); $c = Join-Path $kopie.FullName $rel
    if (-not (Test-Path $c)) { NOGO "Bestand ontbreekt in de back-up: $rel" } elseif ((Hash $f.FullName) -ne (Hash $c)) { NOGO "Steekproef: inhoud verschilt voor $rel (VM draait mogelijk tijdens de back-up: maak de back-up met de VM uit)" } }
}

# 4. Home Assistant-back-up
$ha = Get-Item $HomeAssistantBackup
if ($ha.Length -lt 1MB) { NOGO 'Home Assistant-back-up is verdacht klein (< 1 MB)' }
if (((Get-Date) - $ha.LastWriteTime).TotalHours -gt $MaxUurOud) { NOGO ("Home Assistant-back-up is {0:N0} uur oud" -f ((Get-Date) - $ha.LastWriteTime).TotalHours) }
try { & tar.exe -tf $ha.FullName 2>$null | Out-Null; if ($LASTEXITCODE -eq 0) { OK 'Home Assistant-back-up is een leesbaar archief (tar -tf)' } else { NOGO 'Home Assistant-back-up is geen leesbaar tar-archief (versleuteld? dan kan de inhoud hier niet gecontroleerd worden: test het herstel in een TESTomgeving)' } } catch { NOGO 'tar.exe niet beschikbaar: archief niet gecontroleerd' }
R 'LET OP: een leesbaar archief bewijst nog niet dat het herstel werkt. Doe de herstel-test (scripts/13, of een testherstel van Home Assistant) vóór de definitieve installatie.'

# 5. Extra back-ups (HomeHub, databases, configuraties)
foreach ($e in $ExtraBackups) { $i = Get-Item $e; if ($i.PSIsContainer) { if ((Get-ChildItem $i.FullName -Recurse -File | Measure-Object).Count -eq 0) { NOGO "Lege back-upmap: $e" } else { OK "Extra back-up aanwezig: $e" } } else { if ($i.Length -eq 0) { NOGO "Lege back-up: $e" } else { OK "Extra back-up aanwezig: $e" } } }

# 6. Vrije ruimte op de back-upschijf
try { $l = (Get-Item $BackupMap).PSDrive; $vrij = $l.Free; $tot = (Get-ChildItem $VmMap -Recurse -File | Measure-Object Length -Sum).Sum; if ($vrij -lt 0.1 * $tot) { NOGO 'Weinig vrije ruimte op de back-upschijf (< 10% van de VM-grootte)' } else { OK 'Genoeg vrije ruimte op de back-upschijf' } } catch { R 'Vrije ruimte niet vast te stellen' }

R ''
if ($nogo.Count -eq 0) { R 'EINDOORDEEL: GO voor de installatiefase (voorwaardelijk: herstel-test nog uit te voeren).' } else { R ("EINDOORDEEL: NO-GO ({0} punten). Installeer Proxmox NIET." -f $nogo.Count) }
$regels | Set-Content $Uitvoer -Encoding UTF8; Write-Host "Rapport: $Uitvoer"
if ($nogo.Count -eq 0) { exit 0 } else { exit 2 }
